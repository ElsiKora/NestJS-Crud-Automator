import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedMySqlContainer } from "@testcontainers/mysql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSource } from "typeorm";

import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { MySqlContainer } from "@testcontainers/mysql";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { TRangeDriver, TRangeFixture, TRangeStatement } from "./row-path-millisecond-range/fixture";

import { ApiAuthorizationModule, ApiController, ApiSubscriberModule, EApiRouteType } from "../../src/index";
import { RANGE_FIXTURES, RANGE_MYSQL_JOINED_ENTITIES, RANGE_POSTGRES_PARTITION_SQL, RangeMysqlJoinedModule, RangeMysqlLedgerEntity, RangePostgresLedgerEntity, RangeStatementLogger } from "./row-path-millisecond-range/fixture";

type TResponse = { body: string; json: () => unknown; statusCode: number };
type TRow = Record<string, unknown>;

// The millisecond a path names, and stored values inside and around it.
const INSTANT: string = "2026-01-15T05:06:07.123Z";
const FRACTION_INSIDE: string = "123456";
const FRACTION_INSIDE_OTHER: string = "123789";
// SQLite compares the text it stores, and TypeORM writes a datetime with three digits, so the row a Date addresses there is the one TypeORM writes.
const FRACTION_EXACT: Record<TRangeDriver, string> = { mysql: "123000", postgres: "123000", sqlite: "123" };
const FRACTION_NEXT: string = "124000";
const FRACTION_PREVIOUS: string = "122999";
const WRITE_ROUTES: ReadonlyArray<EApiRouteType> = [EApiRouteType.UPDATE, EApiRouteType.PARTIAL_UPDATE, EApiRouteType.DELETE];

describe("a write route over a composite row path naming a millisecond (E2E)", () => {
	it.each(
		WRITE_ROUTES.flatMap((method: EApiRouteType): Array<[EApiRouteType, string, new () => object]> => [
			[method, "a timestamptz with no precision", RangePostgresLedgerEntity],
			[method, "a datetime(6)", RangeMysqlLedgerEntity],
		]),
	)("fails startup for an enabled %s route over %s", (method: EApiRouteType, _column: string, entity: new () => object) => {
		const routes: Record<string, unknown> = Object.fromEntries(WRITE_ROUTES.filter((other: EApiRouteType): boolean => other !== method).map((other: EApiRouteType): [string, unknown] => [other, { generation: { isEnabled: false } }]));

		expect(() => {
			ApiController({ entity, path: "ledger", routes } as never)(class RangeWriteController {} as never);
		}).toThrow(`generated ${method} route binds "createdAt" in its path, a key column that keeps values finer than a millisecond`);
	});
});

describe.each<TRangeDriver>(["postgres", "sqlite", "mysql"])("a composite row path naming a millisecond of a finer key instant on %s (E2E)", (driver: TRangeDriver) => {
	const fixture: TRangeFixture = RANGE_FIXTURES[driver];
	const { entity, path, table }: TRangeFixture["ledger"] = fixture.ledger;
	const logger: RangeStatementLogger = new RangeStatementLogger();
	let app: INestApplication;
	let container: StartedMySqlContainer | StartedPostgreSqlContainer | undefined;
	let dataSource: DataSource;
	let fastify: { inject: (options: object) => Promise<TResponse> };

	const send = async (method: string, url: string, payload?: object): Promise<TResponse> => await fastify.inject({ headers: payload ? { "content-type": "application/json" } : {}, method, payload, url });

	const quote = (name: string): string => (driver === "mysql" ? `\`${name}\`` : `"${name}"`);

	// Each driver gets the instant as the text it stores: PostgreSQL reads the offset, SQLite and MySQL keep UTC wall-clock text.
	const literal = (fraction: string, day: string = "15"): string => (driver === "postgres" ? `2026-01-${day} 05:06:07.${fraction}+00` : `2026-01-${day} 05:06:07.${fraction}`);

	// Every stored instant as text in UTC, with all its digits, so a test sees a change below the millisecond.
	const storedInstant: Record<TRangeDriver, string> = { mysql: `DATE_FORMAT(\`createdAt\`, '%Y-%m-%d %H:%i:%s.%f')`, postgres: `to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')`, sqlite: `"createdAt"` };
	const rows = async (name: string): Promise<Array<TRow>> => (await dataSource.query(`SELECT ${quote("id")}, ${storedInstant[driver]} AS ${quote("createdAt")}, ${quote("name")} FROM ${quote(name)} ORDER BY ${quote("id")}, ${quote("createdAt")}`)) as Array<TRow>;

	const insert = async (name: string, values: ReadonlyArray<[string, string, string]>): Promise<void> => {
		await dataSource.query(`DELETE FROM ${quote(name)}`);
		await dataSource.query(`INSERT INTO ${quote(name)} (${quote("id")}, ${quote("createdAt")}, ${quote("name")}) VALUES ${values.map(([id, createdAt, rowName]: [string, string, string]): string => `('${id}', '${createdAt}', '${rowName}')`).join(", ")}`);
	};

	const conflictCode = (target: new () => object): string => `${target.name.toUpperCase()}_CONFLICT`;
	const notFoundCode = (target: new () => object): string => `${target.name.toUpperCase()}_NOT_FOUND`;

	const startContainer = async (): Promise<StartedMySqlContainer | StartedPostgreSqlContainer | undefined> => {
		if (driver === "postgres") {
			return await new PostgreSqlContainer("postgres:17-alpine").start();
		}

		return driver === "mysql" ? await new MySqlContainer("mysql:8.4").start() : undefined;
	};

	const connectionOptions = (started: StartedMySqlContainer | StartedPostgreSqlContainer | undefined): object => {
		if (driver === "postgres" && started) {
			return { type: "postgres", url: started.getConnectionUri() };
		}

		// The connection writes and reads a datetime in UTC, which a MySQL ledger of UTC instants needs.
		if (driver === "mysql" && started) {
			return { database: (started as StartedMySqlContainer).getDatabase(), extra: { allowPublicKeyRetrieval: true }, host: started.getHost(), password: (started as StartedMySqlContainer).getUserPassword(), port: started.getPort(), timezone: "Z", type: "mysql", username: (started as StartedMySqlContainer).getUsername() };
		}

		return { database: ":memory:", type: "better-sqlite3" };
	};

	beforeAll(async () => {
		container = await startContainer();

		const reference = await Test.createTestingModule({
			imports: [ApiAuthorizationModule.forRoot({}), ApiSubscriberModule, TypeOrmModule.forRoot({ entities: fixture.entities, logger, logging: ["query"], synchronize: true, ...connectionOptions(container) } as never), fixture.module],
		}).compile();

		app = reference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance() as { inject: (options: object) => Promise<TResponse> };
		dataSource = app.get<DataSource>(getDataSourceToken());

		if (driver === "postgres") {
			for (const statement of RANGE_POSTGRES_PARTITION_SQL) {
				await dataSource.query(statement);
			}
		}
	});

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	describe("one row stored within the millisecond", () => {
		beforeEach(async () => {
			await insert(table, [
				["a", literal(FRACTION_INSIDE), "orig"],
				["a", literal(FRACTION_NEXT), "next"],
				["a", literal(FRACTION_PREVIOUS), "previous"],
				["b", literal(FRACTION_INSIDE_OTHER), "other id"],
			]);
		});

		it("GET reads that row", async () => {
			const response: TResponse = await send("GET", `/${path}/a/${INSTANT}`);

			expect(response.statusCode).toBe(200);
			expect(response.json()).toMatchObject({ id: "a", name: "orig" });

			if (driver !== "sqlite") {
				expect(response.json()).toMatchObject({ createdAt: INSTANT });
			}
		});

		it.each([
			["PATCH", { name: "changed" }],
			["PUT", { name: "changed" }],
			["DELETE", undefined],
		])("%s is not routed and changes no row", async (method: string, payload: object | undefined) => {
			const before: Array<TRow> = await rows(table);

			expect((await send(method, `/${path}/a/${INSTANT}`, payload)).statusCode).toBe(404);
			expect(await rows(table)).toEqual(before);
		});
	});

	describe("one row stored at the start of the millisecond", () => {
		beforeEach(async () => {
			await insert(table, [
				["a", literal(FRACTION_EXACT[driver]), "orig"],
				["a", literal(FRACTION_NEXT), "next"],
				["a", literal(FRACTION_PREVIOUS), "previous"],
			]);
		});

		it("GET reads that row", async () => {
			const response: TResponse = await send("GET", `/${path}/a/${INSTANT}`);

			expect(response.statusCode).toBe(200);
			expect(response.json()).toMatchObject({ createdAt: INSTANT, id: "a", name: "orig" });
		});
	});

	describe("two rows stored within the millisecond", () => {
		beforeEach(async () => {
			await insert(table, [
				["a", literal(FRACTION_EXACT[driver]), "first"],
				["a", literal(FRACTION_INSIDE), "second"],
			]);
		});

		it("GET answers 409 with the entity conflict code", async () => {
			const response: TResponse = await send("GET", `/${path}/a/${INSTANT}`);

			expect(response.statusCode).toBe(409);
			expect(response.json()).toEqual({ error: "Conflict", message: conflictCode(entity), statusCode: 409 });
		});
	});

	describe("no row stored within the millisecond", () => {
		beforeEach(async () => {
			await insert(table, [
				["a", literal(FRACTION_NEXT), "next"],
				["a", literal(FRACTION_PREVIOUS), "previous"],
			]);
		});

		it("GET answers 404", async () => {
			const response: TResponse = await send("GET", `/${path}/a/${INSTANT}`);

			expect(response.statusCode).toBe(404);
			expect(response.json()).toMatchObject({ message: notFoundCode(entity), statusCode: 404 });
		});
	});

	describe.runIf(fixture.joinedLedger !== undefined)("a ledger whose rows load an eager owner", () => {
		const joined: NonNullable<TRangeFixture["joinedLedger"]> = fixture.joinedLedger as NonNullable<TRangeFixture["joinedLedger"]>;

		const insertJoined = async (values: ReadonlyArray<[string, string, string]>): Promise<void> => {
			await dataSource.query(`DELETE FROM ${quote(joined.table)}`);
			await dataSource.query(`DELETE FROM ${quote("range_owners")}`);
			await dataSource.query(`INSERT INTO ${quote("range_owners")} (${quote("id")}, ${quote("name")}) VALUES ('owner-a', 'Owner A')`);
			await dataSource.query(`INSERT INTO ${quote(joined.table)} (${quote("id")}, ${quote("createdAt")}, ${quote("name")}, ${quote("ownerId")}) VALUES ${values.map(([id, createdAt, rowName]: [string, string, string]): string => `('${id}', '${createdAt}', '${rowName}', 'owner-a')`).join(", ")}`);
		};

		it("GET reads the one row of the millisecond with its owner reference", async () => {
			await insertJoined([
				["a", literal(FRACTION_INSIDE), "orig"],
				["a", literal(FRACTION_NEXT), "next"],
				["a", literal(FRACTION_PREVIOUS), "previous"],
			]);

			const response: TResponse = await send("GET", `/${joined.path}/a/${INSTANT}`);

			expect(response.statusCode).toBe(200);
			expect(response.json()).toMatchObject({ id: "a", name: "orig", owner: { id: "owner-a" } });
		});

		it("GET answers 409 for two rows in the millisecond", async () => {
			await insertJoined([
				["a", literal(FRACTION_EXACT[driver]), "first"],
				["a", literal(FRACTION_INSIDE), "second"],
			]);

			const response: TResponse = await send("GET", `/${joined.path}/a/${INSTANT}`);

			expect(response.statusCode).toBe(409);
			expect(response.json()).toEqual({ error: "Conflict", message: conflictCode(joined.entity), statusCode: 409 });
		});

		it("GET answers 404 for an empty millisecond", async () => {
			await insertJoined([["a", literal(FRACTION_NEXT), "next"]]);

			const response: TResponse = await send("GET", `/${joined.path}/a/${INSTANT}`);

			expect(response.statusCode).toBe(404);
			expect(response.json()).toMatchObject({ message: notFoundCode(joined.entity), statusCode: 404 });
		});
	});

	describe.runIf(driver === "mysql")("a GET by the millisecond that loads a relation", () => {
		it("fails startup, because mysql2 reads a joined row back by a key a Date holds", async () => {
			const reference = await Test.createTestingModule({
				imports: [ApiAuthorizationModule.forRoot({}), ApiSubscriberModule, TypeOrmModule.forRoot({ entities: RANGE_MYSQL_JOINED_ENTITIES, synchronize: true, ...connectionOptions(container) } as never), RangeMysqlJoinedModule],
			}).compile();
			const joinedApp: INestApplication = reference.createNestApplication(new FastifyAdapter());

			try {
				await expect(joinedApp.init()).rejects.toThrow(
					'Controller "RangeMysqlJoinedLedgerController" route "get", binding "createdAt" in its path, reads a row by the millisecond its path names and loads relation "owner" of entity "RangeMysqlJoinedLedgerEntity": the mysql driver reads a row with its relations back by the key a JavaScript Date holds, which drops what the column keeps below the millisecond, so a stored row could answer 404 and several rows of the millisecond could answer as none. Declare the key column with precision 0 to 3, so the path matches it exactly, or load no relation in the GET',
				);
			} finally {
				await joinedApp.close().catch((): undefined => undefined);
			}
		});
	});

	describe("a path value that is not the published instant form", () => {
		beforeEach(async () => {
			await insert(table, [["a", literal(FRACTION_INSIDE), "orig"]]);
		});

		it.each([["2026-01-15T05:06:07.123456Z"], ["2026-01-15T05:06:07.1230Z"], ["2026-01-15T05:06:07Z"], ["2026-01-15T05:06:07.123"], ["2026-01-15T14:06:07.123%2B09:00"], ["2026-01-15"], ["2026-02-30T05:06:07.123Z"], ["garbage"]])("GET refuses %s with 400", async (form: string) => {
			const response: TResponse = await send("GET", `/${path}/a/${form}`);

			expect(response.statusCode).toBe(400);
			expect(response.body).not.toContain(form);
		});
	});

	describe.runIf(driver === "postgres")("a ledger partitioned by UTC day", () => {
		const PARTITION: string = "range_ledgers_2026_01_15";

		/**
		 * Asks PostgreSQL for the plan of every statement a request sent to the ledger, with the request's own bound parameters.
		 * @param {() => Promise<TResponse>} request - The request.
		 * @returns {Promise<{ relations: Set<string>; response: TResponse; statements: Array<TRangeStatement> }>} The response, the ledger statements and every relation their plans scan.
		 */
		const planRequest = async (request: () => Promise<TResponse>): Promise<{ relations: Set<string>; response: TResponse; statements: Array<TRangeStatement> }> => {
			logger.statements.length = 0;
			logger.isRecording = true;
			let response: TResponse;

			try {
				response = await request();
			} finally {
				logger.isRecording = false;
			}

			const statements: Array<TRangeStatement> = logger.statements.filter((statement: TRangeStatement): boolean => /^\s*SELECT\b/iu.test(statement.query) && statement.query.includes(`"range_ledgers"`));
			const relations: Set<string> = new Set<string>();

			for (const statement of statements) {
				const plans: Array<{ "QUERY PLAN": unknown }> = (await dataSource.query(`EXPLAIN (FORMAT JSON) ${statement.query}`, statement.parameters)) as Array<{ "QUERY PLAN": unknown }>;

				collectRelations(
					plans.map((plan: { "QUERY PLAN": unknown }): unknown => plan["QUERY PLAN"]),
					relations,
				);
			}

			return { relations, response, statements };
		};

		beforeEach(async () => {
			await insert("range_ledgers", [
				["a", literal(FRACTION_INSIDE, "14"), "day before"],
				["a", literal(FRACTION_INSIDE, "15"), "orig"],
				["b", literal(FRACTION_EXACT[driver], "15"), "exact"],
				["a", literal(FRACTION_INSIDE, "16"), "day after"],
			]);
		});

		it("stores each row in the partition of its UTC day", async () => {
			expect(await dataSource.query(`SELECT "name" FROM "${PARTITION}" ORDER BY "id"`)).toEqual([{ name: "orig" }, { name: "exact" }]);
		});

		it("GET decides the millisecond in one statement with two bound parameters and scans only the partition of its day", async () => {
			const { relations, response, statements } = await planRequest(async (): Promise<TResponse> => await send("GET", `/ledger/a/${INSTANT}`));

			expect(response.statusCode).toBe(200);
			expect(response.json()).toMatchObject({ createdAt: INSTANT, id: "a", name: "orig" });
			expect(statements).toHaveLength(1);
			expect(statements[0]?.query).toMatch(/"createdAt" >= \$\d+ AND [^)]*"createdAt" < \$\d+/u);
			expect(statements[0]?.query).toMatch(/LIMIT 2$/u);
			expect(statements[0]?.query).not.toContain("2026");
			expect(relations).toEqual(new Set<string>([PARTITION]));
		});

		it("GET answers 409 for two rows in the millisecond after one read of that partition only", async () => {
			await dataSource.query(`INSERT INTO "range_ledgers" ("id", "createdAt", "name") VALUES ('a', '${literal(FRACTION_INSIDE_OTHER, "15")}', 'sibling')`);
			const { relations, response, statements } = await planRequest(async (): Promise<TResponse> => await send("GET", `/ledger/a/${INSTANT}`));

			expect(response.statusCode).toBe(409);
			expect(statements).toHaveLength(1);
			expect(relations).toEqual(new Set<string>([PARTITION]));
		});

		it("GET answers 404 for a millisecond of a day without a partition row, scanning only that day", async () => {
			const { relations, response } = await planRequest(async (): Promise<TResponse> => await send("GET", "/ledger/a/2026-01-16T05:06:07.124Z"));

			expect(response.statusCode).toBe(404);
			expect(relations).toEqual(new Set<string>(["range_ledgers_2026_01_16"]));
		});
	});

	describe.runIf(driver === "postgres")("a bound tenant with the instant first in the row path and precision 4", () => {
		beforeEach(async () => {
			await dataSource.query(`DELETE FROM "range_tenant_ledgers"`);
			await dataSource.query(`INSERT INTO "range_tenant_ledgers" ("tenantId", "id", "createdAt", "name") VALUES ('t1', 'a', '2026-01-15 05:06:07.1234+00', 'orig'), ('t2', 'a', '2026-01-15 05:06:07.1235+00', 'other tenant'), ('t1', 'b', '2026-01-15 05:06:07.1230+00', 'exact')`);
		});

		it("GET reads the tenant's row and answers 404 for another tenant's millisecond", async () => {
			expect((await send("GET", `/tenant/t1/ledger/${INSTANT}/a`)).json()).toMatchObject({ createdAt: INSTANT, id: "a", name: "orig", tenantId: "t1" });
			expect((await send("GET", `/tenant/t3/ledger/${INSTANT}/a`)).statusCode).toBe(404);
		});

		it("GET answers 409 for two of the tenant's rows in the millisecond", async () => {
			await dataSource.query(`INSERT INTO "range_tenant_ledgers" ("tenantId", "id", "createdAt", "name") VALUES ('t1', 'a', '2026-01-15 05:06:07.1239+00', 'sibling')`);

			expect((await send("GET", `/tenant/t1/ledger/${INSTANT}/a`)).statusCode).toBe(409);
		});
	});

	describe.runIf(driver === "postgres").each([
		["SAVE", "milli-ledger", "range_milli_ledgers"],
		["PATCH", "milli-patch-ledger", "range_milli_patch_ledgers"],
	])("a writable ledger keyed by a timestamptz(3) that now() fills, under %s persistence", (_persistence: string, milliPath: string, milliTable: string) => {
		beforeEach(async () => {
			await dataSource.query(`DELETE FROM "${milliTable}"`);
		});

		it("creates a row and then reads, patches, puts and deletes it by the instant CREATE returned", async () => {
			const created: TResponse = await send("POST", `/${milliPath}`, { id: "m", name: "orig" });

			expect(created.statusCode).toBe(201);

			const { createdAt } = created.json() as { createdAt: string };
			const [stored] = (await dataSource.query(`SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt" FROM "${milliTable}"`)) as Array<{ createdAt: string }>;

			expect(createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u);
			expect(stored?.createdAt).toBe(createdAt);
			expect((await send("GET", `/${milliPath}/m/${createdAt}`)).json()).toMatchObject({ createdAt, id: "m", name: "orig" });
			expect((await send("PATCH", `/${milliPath}/m/${createdAt}`, { name: "patched" })).json()).toMatchObject({ createdAt, id: "m", name: "patched" });
			expect((await send("PUT", `/${milliPath}/m/${createdAt}`, { name: "put" })).json()).toMatchObject({ createdAt, id: "m", name: "put" });
			expect(await dataSource.query(`SELECT "id", "name" FROM "${milliTable}"`)).toEqual([{ id: "m", name: "put" }]);
			expect((await send("DELETE", `/${milliPath}/m/${createdAt}`)).statusCode).toBe(204);
			expect(await dataSource.query(`SELECT "id" FROM "${milliTable}"`)).toEqual([]);
			expect((await send("GET", `/${milliPath}/m/${createdAt}`)).statusCode).toBe(404);
		});
	});
});

/**
 * Collects the name of every relation a PostgreSQL JSON plan scans. The ModifyTable node of an UPDATE or DELETE names the partitioned table it writes through, which is no scan, so only scan nodes count.
 * @param {unknown} node - A plan node, or the list of plans EXPLAIN returns.
 * @param {Set<string>} relations - Relation names found so far.
 */
function collectRelations(node: unknown, relations: Set<string>): void {
	if (Array.isArray(node)) {
		for (const item of node) {
			collectRelations(item, relations);
		}

		return;
	}

	if (!node || typeof node !== "object") {
		return;
	}

	const record: Record<string, unknown> = node as Record<string, unknown>;

	if (typeof record["Relation Name"] === "string" && typeof record["Node Type"] === "string" && record["Node Type"].endsWith("Scan")) {
		relations.add(record["Relation Name"]);
	}

	for (const value of Object.values(record)) {
		collectRelations(value, relations);
	}
}
