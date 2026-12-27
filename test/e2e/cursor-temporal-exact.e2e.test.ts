import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule, EFilterOrderDirection } from "../../src/index";
import { createExactCursorController, E2eCursorExactAccountEntity, E2eCursorExactEntryEntity, E2eCursorExactEntryService, E2eCursorExactEntrySubscriber, E2eCursorExactLedgerEntity, E2eCursorExactLedgerService, E2eCursorExactOrderEntity, E2eCursorExactOrderLineEntity, E2eCursorExactOrderService, E2eCursorExactStampEntity, E2eCursorExactStampService, E2eCursorExactZonelessEntity, E2eCursorExactZonelessService } from "./cursor-temporal-exact";

type TCursorItem = { createdAt: string; id: string };
type TCursorPage = { items: Array<TCursorItem>; nextCursor: null | string; previousCursor: null | string };
type TCursorPayload = { c: string; v: number; values: Array<unknown> };
type TExplainNode = { "Index Cond"?: string; Plans?: Array<TExplainNode>; "Relation Name"?: string };
type TCoreRow = { createdAt: string; id: string; name: string; rank: number };
type TStatement = { parameters: Array<unknown>; query: string };

const ORIGINAL_TIMEZONE: string | undefined = process.env.TZ;
const PROCESS_TIMEZONE: string = "America/New_York";
// The database session reads in another zone, so no exact value may follow the session zone.
const SESSION_TIMEZONE: string = "Asia/Kathmandu";
const ACCOUNT_ID: string = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LIMIT: number = 2;

// Core's data set: ordered (createdAt DESC, id DESC) it pages as [A, C], [B, D], [E, F].
const CORE_ROWS: ReadonlyArray<TCoreRow> = [
	{ createdAt: "2026-01-01T12:00:00.123900Z", id: "00000000-0000-4000-8000-000000000001", name: "A", rank: 2 },
	{ createdAt: "2026-01-01T12:00:00.123400Z", id: "00000000-0000-4000-8000-000000000002", name: "B", rank: 1 },
	{ createdAt: "2026-01-01T12:00:00.123400Z", id: "00000000-0000-4000-8000-000000000003", name: "C", rank: 2 },
	{ createdAt: "2026-01-01T12:00:00.123000Z", id: "00000000-0000-4000-8000-000000000004", name: "D", rank: 1 },
	{ createdAt: "2026-01-01T00:00:00.000200Z", id: "00000000-0000-4000-8000-000000000005", name: "E", rank: 1 },
	{ createdAt: "2025-12-31T23:59:59.999700Z", id: "00000000-0000-4000-8000-000000000006", name: "F", rank: 2 },
];
const ROW_BY_NAME: ReadonlyMap<string, TCoreRow> = new Map<string, TCoreRow>(CORE_ROWS.map((row: TCoreRow): [string, TCoreRow] => [row.name, row]));
const NAME_BY_ID: ReadonlyMap<string, string> = new Map<string, string>(CORE_ROWS.map((row: TCoreRow): [string, string] => [row.id, row.name]));
const DESCENDING_PAGES: ReadonlyArray<ReadonlyArray<string>> = [
	["A", "C"],
	["B", "D"],
	["E", "F"],
];

const DESCENDING: ReadonlyArray<{ direction: EFilterOrderDirection; field: string }> = [
	{ direction: EFilterOrderDirection.DESC, field: "createdAt" },
	{ direction: EFilterOrderDirection.DESC, field: "id" },
];

const statements: Array<TStatement> = [];

const decodeCursor = (cursor: string): TCursorPayload => JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as TCursorPayload;
const encodeCursor = (payload: TCursorPayload): string => Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
const toNames = (page: TCursorPage): Array<string> => page.items.map((item: TCursorItem): string => NAME_BY_ID.get(item.id) ?? item.id);

const collectRelations = (node: TExplainNode, relations: Set<string>): Set<string> => {
	if (node["Relation Name"]) {
		relations.add(node["Relation Name"]);
	}

	for (const child of node.Plans ?? []) {
		collectRelations(child, relations);
	}

	return relations;
};

const collectIndexConditions = (node: TExplainNode): Array<string> => [...(node["Index Cond"] ? [node["Index Cond"]] : []), ...(node.Plans ?? []).flatMap((child: TExplainNode): Array<string> => collectIndexConditions(child))];

describe("generated CURSOR pagination over microsecond timestamptz order fields (E2E)", () => {
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer;
	let dataSource: DataSource;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	const getPage = async (url: string): Promise<TCursorPage> => {
		const response = await fastify.inject({ method: "GET", url });

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);

		return response.json() as TCursorPage;
	};

	const walk = async (path: string, query: string = ""): Promise<{ backward: Array<TCursorPage>; forward: Array<TCursorPage> }> => {
		const separator: string = query ? `${query}&` : "";
		const forward: Array<TCursorPage> = [await getPage(`${path}?${separator}limit=${LIMIT}`)];

		while (forward.at(-1)?.nextCursor && forward.length < 10) {
			forward.push(await getPage(`${path}?${separator}limit=${LIMIT}&after=${String(forward.at(-1)?.nextCursor)}`));
		}

		const backward: Array<TCursorPage> = [];
		let cursor: null | string | undefined = forward.at(-1)?.previousCursor;

		while (cursor && backward.length < 10) {
			const page: TCursorPage = await getPage(`${path}?${separator}limit=${LIMIT}&before=${cursor}`);

			backward.push(page);
			cursor = page.previousCursor;
		}

		return { backward, forward };
	};

	const expectWalk = async (path: string, expected: ReadonlyArray<ReadonlyArray<string>>, query?: string): Promise<void> => {
		const { backward, forward } = await walk(path, query);
		const forwardNames: Array<Array<string>> = forward.map((page: TCursorPage): Array<string> => toNames(page));
		const backwardNames: Array<Array<string>> = backward.map((page: TCursorPage): Array<string> => toNames(page));

		expect(forwardNames).toEqual(expected);
		expect(forward[0]?.previousCursor).toBeNull();
		expect(forward.at(-1)?.nextCursor).toBeNull();
		// Back from the last page: every earlier page in reverse, the first one ending the walk.
		expect(backwardNames).toEqual(expected.slice(0, -1).toReversed());
		expect(backward.at(-1)?.previousCursor).toBeNull();
		expect(backward.every((page: TCursorPage): boolean => typeof page.nextCursor === "string")).toBe(true);

		for (const names of [forwardNames.flat(), [...backwardNames.flat(), ...(forwardNames.at(-1) ?? [])]]) {
			expect(names.toSorted()).toEqual(expected.flat().toSorted());
		}
	};

	beforeAll(async () => {
		process.env.TZ = PROCESS_TIMEZONE;
		container = await new PostgreSqlContainer("postgres:17-alpine").start();
		const moduleReference = await Test.createTestingModule({
			controllers: [
				createExactCursorController({ entity: E2eCursorExactEntryEntity, path: "exact-entries", service: E2eCursorExactEntryService, tieBreakers: DESCENDING }),
				createExactCursorController({
					entity: E2eCursorExactEntryEntity,
					path: "exact-entries-ascending",
					service: E2eCursorExactEntryService,
					tieBreakers: [
						{ direction: EFilterOrderDirection.ASC, field: "createdAt" },
						{ direction: EFilterOrderDirection.ASC, field: "id" },
					],
				}),
				createExactCursorController({ defaultOrder: [{ direction: EFilterOrderDirection.ASC, field: "rank" }], entity: E2eCursorExactEntryEntity, path: "exact-entries-ranked", service: E2eCursorExactEntryService, tieBreakers: DESCENDING }),
				createExactCursorController({ entity: E2eCursorExactLedgerEntity, isCreatedAtFilterEnabled: true, path: "exact-ledger", service: E2eCursorExactLedgerService, tieBreakers: DESCENDING }),
				createExactCursorController({ entity: E2eCursorExactOrderEntity, include: { lines: true }, path: "exact-orders", service: E2eCursorExactOrderService, tieBreakers: DESCENDING }),
				createExactCursorController({ entity: E2eCursorExactStampEntity, path: "exact-stamps", service: E2eCursorExactStampService, tieBreakers: DESCENDING }),
			],
			imports: [
				TypeOrmModule.forRoot({
					dropSchema: true,
					entities: [E2eCursorExactAccountEntity, E2eCursorExactEntryEntity, E2eCursorExactLedgerEntity, E2eCursorExactOrderEntity, E2eCursorExactOrderLineEntity, E2eCursorExactStampEntity],
					extra: { options: `-c TimeZone=${SESSION_TIMEZONE}` },
					logger: {
						log: (): void => undefined,
						logMigration: (): void => undefined,
						logQuery: (query: string, parameters?: Array<unknown>): void => void statements.push({ parameters: parameters ?? [], query }),
						logQueryError: (): void => undefined,
						logQuerySlow: (): void => undefined,
						logSchemaBuild: (): void => undefined,
					},
					synchronize: true,
					type: "postgres",
					url: container.getConnectionUri(),
				}),
				TypeOrmModule.forFeature([E2eCursorExactEntryEntity, E2eCursorExactLedgerEntity, E2eCursorExactOrderEntity, E2eCursorExactStampEntity]),
				ApiAuthorizationModule.forRoot(),
				ApiSubscriberModule,
			],
			providers: [E2eCursorExactEntryService, E2eCursorExactLedgerService, E2eCursorExactOrderService, E2eCursorExactStampService, E2eCursorExactEntrySubscriber],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		dataSource = app.get<DataSource>(getDataSourceToken());
		fastify = app.getHttpAdapter().getInstance();

		await dataSource.query(`CREATE TABLE e2e_cursor_exact_ledger (id uuid NOT NULL, "createdAt" timestamptz(6) NOT NULL, "accountId" uuid NOT NULL, PRIMARY KEY (id, "createdAt")) PARTITION BY RANGE ("createdAt")`);
		await dataSource.query(`CREATE TABLE e2e_cursor_exact_ledger_20251231 PARTITION OF e2e_cursor_exact_ledger FOR VALUES FROM ('2025-12-31 00:00:00+00') TO ('2026-01-01 00:00:00+00')`);
		await dataSource.query(`CREATE TABLE e2e_cursor_exact_ledger_20260101 PARTITION OF e2e_cursor_exact_ledger FOR VALUES FROM ('2026-01-01 00:00:00+00') TO ('2026-01-02 00:00:00+00')`);
		await dataSource.query(`CREATE TABLE e2e_cursor_exact_ledger_default PARTITION OF e2e_cursor_exact_ledger DEFAULT`);
		await dataSource.query(`INSERT INTO e2e_cursor_exact_accounts (id) VALUES ($1)`, [ACCOUNT_ID]);

		for (const { createdAt, id, rank } of CORE_ROWS) {
			await dataSource.query(`INSERT INTO e2e_cursor_exact_entries (id, "createdAt", rank) VALUES ($1, $2::timestamptz, $3)`, [id, createdAt, rank]);
			await dataSource.query(`INSERT INTO e2e_cursor_exact_ledger (id, "createdAt", "accountId") VALUES ($1, $2::timestamptz, $3)`, [id, createdAt, ACCOUNT_ID]);
			await dataSource.query(`INSERT INTO e2e_cursor_exact_orders (id, "createdAt", "accountId") VALUES ($1, $2::timestamptz, $3)`, [id, createdAt, ACCOUNT_ID]);

			// Two lines per order, so the joined statement repeats every order row.
			for (const line of [1, 2]) {
				await dataSource.query(`INSERT INTO e2e_cursor_exact_order_lines (id, "orderId") VALUES ($1, $2)`, [`${id.slice(0, -2)}${line}${id.slice(-1)}`.replace("-8000-", "-9000-"), id]);
			}

			await dataSource.query(`INSERT INTO e2e_cursor_exact_stamps (id, "createdAt") VALUES ($1, date_trunc('milliseconds', $2::timestamptz))`, [id, createdAt]);
		}
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();

		if (ORIGINAL_TIMEZONE === undefined) {
			delete process.env.TZ;
		} else {
			process.env.TZ = ORIGINAL_TIMEZONE;
		}
	});

	it("stores Core's microsecond instants, an undeclared precision as 6 and the ledger in its UTC day partitions", async () => {
		const columns = (await dataSource.query(`SELECT table_name AS "table", datetime_precision AS "precision" FROM information_schema.columns WHERE column_name = 'createdAt' AND table_name IN ('e2e_cursor_exact_entries', 'e2e_cursor_exact_ledger', 'e2e_cursor_exact_stamps') ORDER BY 1`)) as Array<{ precision: number; table: string }>;
		const partitions = (await dataSource.query(`SELECT tableoid::regclass::text AS "partition", count(*)::int AS "count" FROM e2e_cursor_exact_ledger GROUP BY 1 ORDER BY 1`)) as Array<{ count: number; partition: string }>;
		const stored = (await dataSource.query(`SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt" FROM e2e_cursor_exact_entries ORDER BY id`)) as Array<{ createdAt: string }>;

		expect(columns).toEqual([
			{ precision: 6, table: "e2e_cursor_exact_entries" },
			{ precision: 6, table: "e2e_cursor_exact_ledger" },
			{ precision: 3, table: "e2e_cursor_exact_stamps" },
		]);
		expect(partitions).toEqual([
			{ count: 1, partition: "e2e_cursor_exact_ledger_20251231" },
			{ count: 5, partition: "e2e_cursor_exact_ledger_20260101" },
		]);
		expect(stored.map(({ createdAt }: { createdAt: string }): string => createdAt)).toEqual(CORE_ROWS.map(({ createdAt }: TCoreRow): string => createdAt));
	});

	it.each([
		["a plain table with a uuid primary key and an undeclared precision", "/exact-entries"],
		["a table range-partitioned by UTC day with primary key (id, createdAt)", "/exact-ledger"],
		["an eager relation plus a joined relation that TypeORM pages in two statements", "/exact-orders"],
	])("pages Core's set exactly on %s, forward and backward", async (_label, path) => {
		await expectWalk(path, DESCENDING_PAGES);
	});

	it.each([
		["TypeORM's distinct id query", "/exact-orders", '"distinctAlias"'],
		["the key page of a temporal primary key", "/exact-ledger", "crud_automator_key_page"],
	])("reads the exact text in the entity statement when %s pages the window first", async (_label, path, pageMarker) => {
		statements.length = 0;
		await getPage(`${path}?limit=${LIMIT}`);

		const reads: Array<string> = statements.map(({ query }: TStatement): string => query).filter((query: string): boolean => query.startsWith("SELECT"));
		const pageIndex: number = reads.findIndex((query: string): boolean => query.includes(pageMarker));
		// The statement that loads the entities follows the page statement and carries the selection itself.
		const exactIndex: number = reads.findIndex((query: string, index: number): boolean => index > pageIndex && query.includes("crud_automator_exact_value_0"));

		expect(pageIndex).toBeGreaterThanOrEqual(0);
		expect(exactIndex).toBeGreaterThan(pageIndex);
		expect(reads[exactIndex]).toContain(`to_char(`);
		expect(reads[exactIndex]).not.toContain(pageMarker);
	});

	it("pages an ascending order exactly", async () => {
		await expectWalk("/exact-entries-ascending", [
			["F", "E"],
			["D", "B"],
			["C", "A"],
		]);
	});

	it("pages the temporal field exactly in the middle of a composite order", async () => {
		// (rank ASC, createdAt DESC, id DESC): rank 1 holds B, D, E and rank 2 holds A, C, F.
		await expectWalk("/exact-entries-ranked", [
			["B", "D"],
			["E", "A"],
			["C", "F"],
		]);
	});

	it("carries the database's own six-digit UTC text in the token while list items publish milliseconds", async () => {
		const page: TCursorPage = await getPage(`/exact-entries?limit=${LIMIT}`);
		const payload: TCursorPayload = decodeCursor(String(page.nextCursor));

		expect(page.items).toEqual([
			{ createdAt: "2026-01-01T12:00:00.123Z", id: ROW_BY_NAME.get("A")?.id, rank: 2 },
			{ createdAt: "2026-01-01T12:00:00.123Z", id: ROW_BY_NAME.get("C")?.id, rank: 2 },
		]);
		expect(payload).toEqual({ c: expect.stringMatching(/^[\da-f]{64}$/u), v: 1, values: ["2026-01-01T12:00:00.123400Z", ROW_BY_NAME.get("C")?.id] });
	});

	it("keeps a millisecond timestamptz on the Date path with a three-digit token", async () => {
		const page: TCursorPage = await getPage(`/exact-stamps?limit=${LIMIT}`);
		const payload: TCursorPayload = decodeCursor(String(page.nextCursor));
		const exact: TCursorPayload = { ...payload, values: ["2026-01-01T12:00:00.123000Z", payload.values[1]] };
		const refused = await fastify.inject({ method: "GET", url: `/exact-stamps?limit=${LIMIT}&after=${encodeCursor(exact)}` });

		// Rounded to milliseconds, A, B, C and D share one instant and page by id.
		expect(toNames(page)).toEqual(["D", "C"]);
		expect(payload.values).toEqual(["2026-01-01T12:00:00.123Z", ROW_BY_NAME.get("C")?.id]);
		expect(refused.statusCode).toBe(HttpStatus.BAD_REQUEST);
		expect(refused.json()).toMatchObject({ message: "CURSOR_NOT_VALID" });
	});

	it.each([
		["millisecond text", "2026-01-01T12:00:00.123Z"],
		["seven fractional digits", "2026-01-01T12:00:00.1234000Z"],
		["an offset", "2026-01-01T12:00:00.123400+00:00"],
		["a space separator", "2026-01-01 12:00:00.123400Z"],
		["a lowercase zone", "2026-01-01T12:00:00.123400z"],
		["an impossible date", "2026-02-30T12:00:00.123400Z"],
		["an impossible time", "2026-01-01T24:00:00.000000Z"],
		["year zero", "0000-01-01T00:00:00.000000Z"],
		["an expanded year", "+12026-01-01T12:00:00.123400Z"],
		["a number", 1_767_268_800_123],
	])("rejects %s as an exact token value with CURSOR_NOT_VALID", async (_label, value) => {
		const page: TCursorPage = await getPage(`/exact-entries?limit=${LIMIT}`);
		const payload: TCursorPayload = decodeCursor(String(page.nextCursor));

		payload.values[0] = value;

		const response = await fastify.inject({ method: "GET", url: `/exact-entries?limit=${LIMIT}&after=${encodeCursor(payload)}` });

		expect(response.statusCode).toBe(HttpStatus.BAD_REQUEST);
		expect(response.json()).toMatchObject({ message: "CURSOR_NOT_VALID" });
	});

	describe("stored values outside the token years", () => {
		const OUTSIDE_ID: string = "00000000-0000-4000-8000-000000000007";

		const withOutsideEntry = async (createdAt: string, callback: () => Promise<void>): Promise<void> => {
			await dataSource.query(`INSERT INTO e2e_cursor_exact_entries (id, "createdAt", rank) VALUES ($1, $2::timestamptz, 1)`, [OUTSIDE_ID, createdAt]);

			try {
				await callback();
			} finally {
				await dataSource.query(`DELETE FROM e2e_cursor_exact_entries WHERE id = $1`, [OUTSIDE_ID]);
			}
		};

		it("serves a value before the common era inside a window and fails closed only where it must become a cursor", async () => {
			// to_char writes 44 BC without a sign; read as a year of the common era it would seek from the wrong instant.
			await withOutsideEntry("0044-03-15 12:00:00.123456+00 BC", async () => {
				const completeWindow: TCursorPage = await getPage(`/exact-entries?limit=7`);
				const sixRows: TCursorPage = await getPage(`/exact-entries?limit=6`);
				const boundary = await fastify.inject({ method: "GET", url: `/exact-entries?limit=6&after=${String(sixRows.nextCursor)}` });

				expect(completeWindow.items).toHaveLength(7);
				expect(completeWindow.nextCursor).toBeNull();
				expect(toNames(sixRows)).toEqual(DESCENDING_PAGES.flat());
				expect(decodeCursor(String(sixRows.nextCursor)).values).toEqual([ROW_BY_NAME.get("F")?.createdAt, ROW_BY_NAME.get("F")?.id]);
				expect(boundary.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
			});
		});

		it("fails closed on a value beyond year 9999 only where it must become a cursor", async () => {
			await withOutsideEntry("10000-06-01 00:00:00.000001+00", async () => {
				const completeWindow: TCursorPage = await getPage(`/exact-entries?limit=7`);
				const boundary = await fastify.inject({ method: "GET", url: `/exact-entries?limit=1` });

				expect(completeWindow.items).toHaveLength(7);
				expect(boundary.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
			});
		});

		it("fails closed on a stored infinity in every window that reads it", async () => {
			await withOutsideEntry("infinity", async () => {
				const unreadValue: TCursorPage = await getPage(`/exact-entries-ascending?limit=2`);
				const overflowRow = await fastify.inject({ method: "GET", url: `/exact-entries-ascending?limit=6` });

				expect(toNames(unreadValue)).toEqual(["F", "E"]);
				expect(overflowRow.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
			});
		});
	});

	it("seeks from the values the window statement read when an AFTER getMany subscriber deletes the boundary row", async () => {
		const boundary: TCoreRow | undefined = ROW_BY_NAME.get("C");

		if (!boundary) {
			throw new Error("Missing row C");
		}

		E2eCursorExactEntrySubscriber.deletedIds = [];
		E2eCursorExactEntrySubscriber.deletingIds = new Set<string>([boundary.id]);

		try {
			const first: TCursorPage = await getPage(`/exact-entries?limit=${LIMIT}`);

			E2eCursorExactEntrySubscriber.deletingIds = new Set<string>();

			const remaining = (await dataSource.query(`SELECT count(*)::int AS "count" FROM e2e_cursor_exact_entries WHERE id = $1`, [boundary.id])) as Array<{ count: number }>;
			const second: TCursorPage = await getPage(`/exact-entries?limit=${LIMIT}&after=${String(first.nextCursor)}`);

			expect(E2eCursorExactEntrySubscriber.deletedIds).toEqual([boundary.id]);
			expect(remaining).toEqual([{ count: 0 }]);
			expect(toNames(first)).toEqual(["A", "C"]);
			expect(decodeCursor(String(first.nextCursor)).values).toEqual([boundary.createdAt, boundary.id]);
			expect(toNames(second)).toEqual(["B", "D"]);
		} finally {
			E2eCursorExactEntrySubscriber.deletingIds = new Set<string>();
			await dataSource.query(`INSERT INTO e2e_cursor_exact_entries (id, "createdAt", rank) VALUES ($1, $2::timestamptz, $3) ON CONFLICT DO NOTHING`, [boundary.id, boundary.createdAt, boundary.rank]);
		}
	});

	it("seeks the partitioned table only in the partition of a route that bounds createdAt", async () => {
		const explainRelations = async (query: string): Promise<Set<string>> => {
			statements.length = 0;
			const { forward } = await walk("/exact-ledger", query);
			const ledgerStatements: Array<TStatement> = statements.filter(({ query: sql }: TStatement): boolean => sql.startsWith("SELECT") && sql.includes("e2e_cursor_exact_ledger"));
			const relations: Set<string> = new Set<string>();

			expect(forward.length).toBeGreaterThan(1);
			expect(ledgerStatements.length).toBeGreaterThan(0);

			for (const { parameters, query: sql } of ledgerStatements) {
				const [{ "QUERY PLAN": plans }] = (await dataSource.query(`EXPLAIN (FORMAT JSON) ${sql}`, parameters)) as [{ "QUERY PLAN": Array<{ Plan: TExplainNode }> }];

				for (const { Plan: plan } of plans) {
					collectRelations(plan, relations);
				}
			}

			return new Set<string>([...relations].filter((relation: string): boolean => relation.startsWith("e2e_cursor_exact_ledger")));
		};

		const bounded: Set<string> = await explainRelations("createdAt[operator]=between&createdAt[values]=2026-01-01T00:00:00.000Z&createdAt[values]=2026-01-01T23:59:59.999Z");
		const unbounded: Set<string> = await explainRelations("");

		expect([...bounded]).toEqual(["e2e_cursor_exact_ledger_20260101"]);
		expect([...unbounded].toSorted()).toEqual(["e2e_cursor_exact_ledger_20251231", "e2e_cursor_exact_ledger_20260101", "e2e_cursor_exact_ledger_default"]);
	});

	it.each([
		["a descending microsecond field", "/exact-entries", "e2e_cursor_exact_entries", ["<=", ">="]],
		["an ascending microsecond field", "/exact-entries-ascending", "e2e_cursor_exact_entries", [">=", "<="]],
		["a descending millisecond field", "/exact-stamps", "e2e_cursor_exact_stamps", ["<=", ">="]],
	])("starts the index scan of the window and of the opposite probe at the cursor over %s", async (_label: string, path: string, table: string, operators: Array<string>) => {
		const first: TCursorPage = await getPage(`${path}?limit=${LIMIT}`);

		statements.length = 0;
		await getPage(`${path}?limit=${LIMIT}&after=${String(first.nextCursor)}`);

		const reads: Array<TStatement> = statements.filter(({ query: sql }: TStatement): boolean => sql.startsWith("SELECT") && sql.includes(table));
		const conditions: Array<string> = [];
		const queryRunner = dataSource.createQueryRunner();

		expect(reads).toHaveLength(2);
		await queryRunner.startTransaction();

		try {
			// The index and the settings end with the transaction; without them the planner reads six rows sequentially.
			await queryRunner.query(`CREATE INDEX ON ${table} ("createdAt" DESC, id DESC)`);

			for (const setting of ["enable_bitmapscan", "enable_seqscan", "enable_sort"]) {
				await queryRunner.query(`SET LOCAL ${setting} = off`);
			}

			for (const { parameters, query: sql } of reads) {
				const [{ "QUERY PLAN": plans }] = (await queryRunner.query(`EXPLAIN (FORMAT JSON) ${sql}`, parameters)) as [{ "QUERY PLAN": Array<{ Plan: TExplainNode }> }];

				conditions.push(plans.flatMap(({ Plan: plan }: { Plan: TExplainNode }): Array<string> => collectIndexConditions(plan)).join(" "));
			}
		} finally {
			await queryRunner.rollbackTransaction();
			await queryRunner.release();
		}

		expect(conditions[0]).toContain(`"createdAt" ${String(operators[0])} `);
		expect(conditions[1]).toContain(`"createdAt" ${String(operators[1])} `);
	});

	it("pages the bounded partitioned route exactly", async () => {
		await expectWalk("/exact-ledger", [["A", "C"], ["B", "D"], ["E"]], "createdAt[operator]=between&createdAt[values]=2026-01-01T00:00:00.000Z&createdAt[values]=2026-01-01T23:59:59.999Z");
	});

	it("refuses at startup a millisecond field whose physical column holds microseconds, also on a partitioned table", async () => {
		// A table of its own database, so the declared precision 3 of the stamps entity meets the physical column it would meet in a database migrated by hand.
		await dataSource.query(`CREATE DATABASE e2e_cursor_exact_physical`);

		const url: string = container.getConnectionUri().replace(/\/[^/]+$/u, "/e2e_cursor_exact_physical");
		const startStamps = async (): Promise<INestApplication> => {
			const moduleReference = await Test.createTestingModule({
				controllers: [createExactCursorController({ entity: E2eCursorExactStampEntity, path: "exact-stamps", service: E2eCursorExactStampService, tieBreakers: DESCENDING })],
				imports: [TypeOrmModule.forRoot({ entities: [E2eCursorExactStampEntity], synchronize: false, type: "postgres", url }), TypeOrmModule.forFeature([E2eCursorExactStampEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
				providers: [E2eCursorExactStampService],
			}).compile();

			return moduleReference.createNestApplication(new FastifyAdapter());
		};
		const physical: DataSource = new DataSource({ type: "postgres", url });

		await physical.initialize();

		try {
			await physical.query(`CREATE TABLE e2e_cursor_exact_stamps (id uuid NOT NULL, "createdAt" timestamptz(3) NOT NULL, PRIMARY KEY (id)) PARTITION BY HASH (id)`);
			await physical.query(`CREATE TABLE e2e_cursor_exact_stamps_0 PARTITION OF e2e_cursor_exact_stamps FOR VALUES WITH (MODULUS 1, REMAINDER 0)`);

			const millisecondApp: INestApplication = await startStamps();

			try {
				await expect(millisecondApp.init()).resolves.toBe(millisecondApp);
			} finally {
				await millisecondApp.close();
			}

			await physical.query(`ALTER TABLE e2e_cursor_exact_stamps ALTER COLUMN "createdAt" TYPE timestamptz(6)`);

			const microsecondApp: INestApplication = await startStamps();

			try {
				await expect(microsecondApp.init()).rejects.toThrow(': CURSOR GET_LIST date order field "createdAt" of entity "E2eCursorExactStampEntity" declares timestamptz precision 3, but its physical column "createdAt" has precision 6, so paging by milliseconds would skip or repeat rows tied within one millisecond; remove the declared precision or declare precision 6');
			} finally {
				await microsecondApp.close();
			}
		} finally {
			await physical.destroy();
		}
	});

	it("refuses at route build a microsecond date order field that is not timestamptz", async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [createExactCursorController({ entity: E2eCursorExactZonelessEntity, path: "exact-zoneless", service: E2eCursorExactZonelessService, tieBreakers: DESCENDING })],
			imports: [TypeOrmModule.forRoot({ entities: [E2eCursorExactZonelessEntity], synchronize: false, type: "postgres", url: container.getConnectionUri() }), TypeOrmModule.forFeature([E2eCursorExactZonelessEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [E2eCursorExactZonelessService],
		}).compile();
		const zonelessApp: INestApplication = moduleReference.createNestApplication(new FastifyAdapter());

		try {
			await expect(zonelessApp.init()).rejects.toThrow(/date order field "createdAt" requires PostgreSQL timestamptz storage/u);
		} finally {
			await zonelessApp.close();
		}
	});
});
