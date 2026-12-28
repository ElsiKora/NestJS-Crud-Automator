import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedMySqlContainer } from "@testcontainers/mysql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSource, DataSourceOptions, FindOptionsWhere, Logger } from "typeorm";

import type { ApiServiceBase, IApiBaseEntity, IApiGetListResponseResult } from "../../src/index";
import type { ICeilingFixture } from "./page-count-ceiling";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { MySqlContainer } from "@testcontainers/mysql";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { And, In, LessThan, MoreThan, Not } from "typeorm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";
import { CEILING_BUCKET_ROWS, CEILING_DOCUMENT_ROWS, CEILING_TABLES, createCeilingFixture } from "./page-count-ceiling";

type TItem = { id: string; owner?: { id: string } };
type TPage = { count: number; currentPage: number; isTotalCountExact?: boolean; items: Array<TItem>; totalCount: number; totalPages: number };

const CEILING: number = 10_000;
const TABLE_ROWS: number = CEILING_BUCKET_ROWS.exact + CEILING_BUCKET_ROWS.over;
const COUNT_LIMIT: string = `LIMIT ${String(CEILING + 1)}`;
/** Items 1 to 12,000 carry two "wide" tags each, items 1 to 6,000 two "narrow" ones, so a count of joined rows would exceed the ceiling for both. */
const WIDE_TAGGED_ITEMS: number = 12_000;
const NARROW_TAGGED_ITEMS: number = 6000;
const CHEAP_ROWS: number = 9000;
const DEAR_ROWS: number = TABLE_ROWS - CHEAP_ROWS;

/** Records the statements of one request. */
class CeilingStatementLogger implements Logger {
	public isRecording: boolean = false;

	public readonly statements: Array<string> = [];

	public log(): void {}

	public logMigration(): void {}

	public logQuery(query: string): void {
		if (this.isRecording) {
			this.statements.push(query);
		}
	}

	public logQueryError(): void {}

	public logQuerySlow(): void {}

	public logSchemaBuild(): void {}
}

type TDialect = "mysql" | "postgres" | "sqlite";

/**
 * Fills the tables: the first 10,000 rows of the items and the ledger form the bucket "exact" of the north owner, the next 10,001 the bucket "over" of the south owner.
 * Every price is stored in cents: 1 for the first 9,000 rows, 5 for the others.
 * @param {DataSource} dataSource - Connected data source
 * @param {TDialect} dialect - Database of the data source
 * @returns {Promise<void>} Resolves once the rows are stored
 */
const seed = async (dataSource: DataSource, dialect: TDialect): Promise<void> => {
	const series = (rows: number): string => (dialect === "postgres" ? `(SELECT generate_series(1, ${String(rows)}) AS n) AS numbers` : `(WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter WHERE n < ${String(rows)}) SELECT n FROM counter) AS numbers`);
	const key = (letter: string): string => (dialect === "mysql" ? `CONCAT('${letter}', 100000 + n)` : `'${letter}' || CAST(100000 + n AS varchar)`);
	const split = (first: string, second: string): string => `CASE WHEN n <= ${String(CEILING_BUCKET_ROWS.exact)} THEN '${first}' ELSE '${second}' END`;
	const price: string = `CASE WHEN n <= ${String(CHEAP_ROWS)} THEN 100 ELSE 500 END`;
	const instants: Record<TDialect, string> = { mysql: "TIMESTAMPADD(SECOND, n, '2026-01-01')", postgres: "TIMESTAMPTZ '2026-01-01 00:00:00.000123+00' + n * INTERVAL '1 second'", sqlite: "strftime('%Y-%m-%d %H:%M:%f', '2026-01-01', '+' || n || ' seconds')" };
	// MySQL quotes names with backticks and stops a recursion at 1,000 rows by default.
	const insert = async (table: string, columns: string, select: string): Promise<void> => {
		await dataSource.query(dialect === "mysql" ? `INSERT /*+ SET_VAR(cte_max_recursion_depth = 100000) */ INTO ${table} (${columns.replaceAll('"', "`")}) ${select}` : `INSERT INTO ${table} (${columns}) ${select}`);
	};

	await insert(CEILING_TABLES.owner, "id, region, credit", "VALUES ('north', 'north', 100), ('south', 'south', 500)");
	await insert(CEILING_TABLES.item, 'id, bucket, "ownerId", price', `SELECT ${key("i")}, ${split("exact", "over")}, ${split("north", "south")}, ${price} FROM ${series(TABLE_ROWS)}`);
	await insert(CEILING_TABLES.ledger, 'id, "createdAt", bucket, "ownerId", price', `SELECT ${key("l")}, ${instants[dialect]}, ${split("exact", "over")}, ${split("north", "south")}, ${price} FROM ${series(TABLE_ROWS)}`);
	await insert(CEILING_TABLES.document, "id, kind", `SELECT ${key("n")}, 'note' FROM ${series(CEILING_DOCUMENT_ROWS.note)}`);
	await insert(CEILING_TABLES.document, "id, kind", `SELECT ${key("m")}, 'memo' FROM ${series(CEILING_DOCUMENT_ROWS.memo)}`);

	for (const [label, rows] of [
		["wide-a", WIDE_TAGGED_ITEMS],
		["wide-b", WIDE_TAGGED_ITEMS],
		["narrow-a", NARROW_TAGGED_ITEMS],
		["narrow-b", NARROW_TAGGED_ITEMS],
	] as const) {
		await insert(CEILING_TABLES.tag, 'id, label, "itemId"', `SELECT ${key(`${label}-`)}, '${label}', ${key("i")} FROM ${series(rows)}`);
	}

	if (dialect === "postgres") {
		await dataSource.query("ANALYZE");
	}
};

describe.each([
	{ dialect: "postgres", instant: { type: "timestamptz" }, name: "PostgreSQL", prefix: "Pg" },
	{ dialect: "sqlite", instant: { type: "datetime" }, name: "SQLite", prefix: "Lite" },
	{ dialect: "mysql", instant: { precision: 6, type: "datetime" }, name: "MySQL", prefix: "My" },
] as const)("the total count ceiling of generated PAGE lists on $name (E2E)", ({ dialect, instant, prefix }) => {
	const fixture: ICeilingFixture = createCeilingFixture(prefix, instant);
	const logger: CeilingStatementLogger = new CeilingStatementLogger();
	let app: INestApplication | undefined;
	let container: StartedMySqlContainer | StartedPostgreSqlContainer | undefined;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	/**
	 * Requests one list and returns its page with the count statements it ran.
	 * @param {string} url - The request
	 * @returns {Promise<{ counts: Array<string>; page: TPage }>} The page and its count statements
	 */
	const list = async (url: string): Promise<{ counts: Array<string>; page: TPage }> => {
		logger.statements.length = 0;
		logger.isRecording = true;
		let response: { json: () => unknown; statusCode: number };

		try {
			response = await fastify.inject({ method: "GET", url });
		} finally {
			logger.isRecording = false;
		}

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);

		return { counts: logger.statements.filter((statement: string): boolean => statement.includes("COUNT(")), page: response.json() as TPage };
	};

	beforeAll(async () => {
		if (dialect !== "sqlite") {
			container = dialect === "postgres" ? await new PostgreSqlContainer("postgres:17-alpine").start() : await new MySqlContainer("mysql:8.4").start();
		}

		const connection: Partial<DataSourceOptions> = container ? { ...(dialect === "mysql" ? { extra: { allowPublicKeyRetrieval: true } } : {}), type: dialect as "mysql" | "postgres", url: container.getConnectionUri() } : { database: ":memory:", type: "better-sqlite3" };

		const moduleReference = await Test.createTestingModule({
			controllers: fixture.controllers,
			imports: [TypeOrmModule.forRoot({ ...connection, entities: fixture.entities, logger, logging: ["query"], synchronize: true } as DataSourceOptions), TypeOrmModule.forFeature(fixture.entities), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: fixture.providers,
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();
		await seed(app.get<DataSource>(getDataSourceToken()), dialect);
	}, 120_000);

	afterEach(() => {
		delete fixture.scope.afterFunction;
		delete fixture.scope.afterRoute;
		delete fixture.scope.isFrozen;
		delete fixture.scope.where;
	});

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	it("counts 10,000 matching rows exactly", async () => {
		const { counts, page } = await list("/items?limit=100&page=1&bucket[operator]=eq&bucket[value]=exact");

		expect(page).toMatchObject({ count: 100, currentPage: 1, isTotalCountExact: true, totalCount: CEILING, totalPages: 100 });
		expect(counts).toHaveLength(1);
	});

	it("reports 10,001 matching rows as the ceiling, through a count statement that stops at one row above it", async () => {
		const { counts, page } = await list("/items?limit=30&page=1&bucket[operator]=eq&bucket[value]=over");

		expect(page).toMatchObject({ count: 30, isTotalCountExact: false, totalCount: CEILING, totalPages: 334 });
		expect(counts).toHaveLength(1);
		expect(counts[0]).toContain(COUNT_LIMIT);
	});

	it("counts the rows of a list with an eager to-one relation without its join and without DISTINCT", async () => {
		const { counts, page } = await list("/items?limit=10&page=2");

		expect(page).toMatchObject({ count: 10, currentPage: 2, isTotalCountExact: false, totalCount: CEILING, totalPages: 1000 });
		expect(page.items[0]?.owner).toEqual({ id: expect.any(String) as string });
		expect(counts[0]).toContain(COUNT_LIMIT);
		expect(counts[0]).not.toContain("JOIN");
		expect(counts[0]).not.toContain("DISTINCT");
	});

	it("returns the rows of a page beyond the ceiling", async () => {
		const { counts, page } = await list("/manual-items?limit=100&page=101");

		expect(page).toMatchObject({ count: 100, currentPage: 101, isTotalCountExact: false, totalCount: CEILING, totalPages: 100 });
		expect(counts[0]).toContain(COUNT_LIMIT);
	});

	it("takes the total from a last page beyond the ceiling without a count statement, and still reports the ceiling", async () => {
		const { counts, page } = await list("/manual-items?limit=100&page=201");

		expect(page).toMatchObject({ count: 1, currentPage: 201, isTotalCountExact: false, totalCount: CEILING, totalPages: 100 });
		expect(counts).toEqual([]);
	});

	it.each([
		["north", { isTotalCountExact: true, totalCount: CEILING }],
		["south", { isTotalCountExact: false, totalCount: CEILING }],
	] as const)("counts rows without DISTINCT under a scope over the to-one owner of the %s", async (region, expected) => {
		fixture.scope.where = { owner: { region } } as FindOptionsWhere<IApiBaseEntity>;
		const { counts, page } = await list("/items?limit=10&page=1");

		expect(page).toMatchObject({ ...expected, totalPages: 1000 });
		expect(page.items.every((item: TItem): boolean => item.owner?.id === region)).toBe(true);
		expect(counts[0]).toContain("JOIN");
		expect(counts[0]).toContain(COUNT_LIMIT);
		expect(counts[0]).not.toContain("DISTINCT");
	});

	it.each([
		["narrow", { isTotalCountExact: true, totalCount: NARROW_TAGGED_ITEMS, totalPages: NARROW_TAGGED_ITEMS / 10 }],
		["wide", { isTotalCountExact: false, totalCount: CEILING, totalPages: 1000 }],
	] as const)("counts each row once when a %s scope over a to-many relation matches it twice", async (tag, expected) => {
		fixture.scope.where = { tags: { label: In([`${tag}-a`, `${tag}-b`]) } } as FindOptionsWhere<IApiBaseEntity>;
		const { counts, page } = await list("/items?limit=10&page=1");

		expect(page).toMatchObject(expected);
		expect(new Set<string>(page.items.map((item: TItem): string => item.id)).size).toBe(10);
		expect(counts[0]).toContain("DISTINCT");
		expect(counts[0]).toContain(COUNT_LIMIT);
	});

	it.each([
		["exact", true],
		["over", false],
	] as const)("applies the ceiling to an entity with a temporal primary key and an eager relation, bucket %s", async (bucket, isTotalCountExact) => {
		const { counts, page } = await list(`/ledgers?limit=50&page=3&bucket[operator]=eq&bucket[value]=${bucket}`);

		expect(page).toMatchObject({ count: 50, currentPage: 3, isTotalCountExact, totalCount: CEILING, totalPages: 200 });
		expect(counts).toHaveLength(1);
		expect(counts[0]).toContain(COUNT_LIMIT);
		expect(counts[0]).not.toContain("JOIN");
		expect(counts[0]).not.toContain("DISTINCT");
	});

	it("reports an empty list as zero rows and zero pages", async () => {
		const { counts, page } = await list("/items?limit=10&page=1&bucket[operator]=eq&bucket[value]=none");

		expect(page).toEqual({ count: 0, currentPage: 0, isTotalCountExact: true, items: [], totalCount: 0, totalPages: 0 });
		expect(counts).toEqual([]);
	});

	it("keeps the exact count of a direct getList", async () => {
		const service: ApiServiceBase<IApiBaseEntity> = app?.get(fixture.itemService) as ApiServiceBase<IApiBaseEntity>;

		expect(await service.getList({ take: 10 })).toMatchObject({ count: 10, isTotalCountExact: true, totalCount: TABLE_ROWS, totalPages: 2001 });
	});

	it("keeps the exact count of a direct getList made while a generated request runs", async () => {
		const service: ApiServiceBase<IApiBaseEntity> = app?.get(fixture.itemService) as ApiServiceBase<IApiBaseEntity>;
		let direct: IApiGetListResponseResult<IApiBaseEntity> | undefined;

		fixture.scope.afterFunction = async (): Promise<undefined> => {
			// The direct call runs this subscriber too.
			delete fixture.scope.afterFunction;
			direct = await service.getList({ take: 10 });
		};

		const { page } = await list("/items?limit=10&page=1");

		expect(page).toMatchObject({ isTotalCountExact: false, totalCount: CEILING });
		expect(direct).toMatchObject({ isTotalCountExact: true, totalCount: TABLE_ROWS });
	});

	describe("a condition on a column with a transformer", () => {
		it.each([
			["MoreThan", (): object => ({ price: MoreThan(3) }), DEAR_ROWS],
			["In", (): object => ({ price: In([5, 6]) }), DEAR_ROWS],
			["Not", (): object => ({ price: Not(5) }), CHEAP_ROWS],
			["Not over an operator", (): object => ({ price: Not(LessThan(3)) }), DEAR_ROWS],
			["And", (): object => ({ price: And(MoreThan(0), LessThan(3)) }), CHEAP_ROWS],
			["a joined entity", (): object => ({ owner: { credit: LessThan(3) } }), CEILING_BUCKET_ROWS.exact],
		] as const)("binds the operand of %s once in the page and in the count, on a plain and on a temporal key", async (_label, createWhere, matching) => {
			const total: object = { isTotalCountExact: matching <= CEILING, totalCount: Math.min(matching, CEILING) };

			for (const path of ["items", "ledgers"]) {
				fixture.scope.where = createWhere() as FindOptionsWhere<IApiBaseEntity>;
				const { counts, page } = await list(`/${path}?limit=10&page=1`);

				expect(page).toMatchObject({ count: 10, ...total });
				expect(counts).toHaveLength(1);
			}
		});

		it("binds the operand of a direct getList over a temporal key once", async () => {
			const service: ApiServiceBase<IApiBaseEntity> = app?.get(fixture.ledgerService) as ApiServiceBase<IApiBaseEntity>;

			expect(await service.getList({ take: 10, where: { price: MoreThan(3) } as FindOptionsWhere<IApiBaseEntity> })).toMatchObject({ count: 10, totalCount: DEAR_ROWS });
		});
	});

	describe("an AFTER subscriber that returns an envelope without isTotalCountExact", () => {
		const dropExactness = async ({ count, currentPage, items, totalCount, totalPages }: IApiGetListResponseResult<IApiBaseEntity>): Promise<object> => Object.freeze({ count, currentPage, items, totalCount, totalPages });

		it.each([
			["exact", true],
			["over", false],
		] as const)("still answers what the read says, bucket %s", async (bucket, isTotalCountExact) => {
			for (const hook of ["afterFunction", "afterRoute"] as const) {
				fixture.scope[hook] = dropExactness;
				const { page } = await list(`/items?limit=10&page=1&bucket[operator]=eq&bucket[value]=${bucket}`);

				expect(page, hook).toMatchObject({ count: 10, isTotalCountExact, totalCount: CEILING });
				delete fixture.scope[hook];
			}
		});

		it("keeps the value a subscriber sets", async () => {
			fixture.scope.afterRoute = async (result: IApiGetListResponseResult<IApiBaseEntity>): Promise<object> => ({ ...result, isTotalCountExact: true, totalCount: 42 });

			expect((await list("/items?limit=10&page=1")).page).toMatchObject({ isTotalCountExact: true, totalCount: 42 });
		});
	});

	it("counts a list whose BEFORE subscriber returns frozen options", async () => {
		fixture.scope.isFrozen = true;
		const { counts, page } = await list("/items?limit=10&page=1&bucket[operator]=eq&bucket[value]=over");

		expect(page).toMatchObject({ count: 10, isTotalCountExact: false, totalCount: CEILING });
		expect(counts).toHaveLength(1);
	});

	it("applies the ceiling to a relation filter that reads its target in an EXISTS subquery", async () => {
		const { counts, page } = await list("/owned-items?limit=10&page=1&owner.id[operator]=eq&owner.id[value]=south");

		expect(page).toMatchObject({ count: 10, isTotalCountExact: false, totalCount: CEILING, totalPages: 1000 });
		expect(counts[0]).toContain("EXISTS");
		expect(counts[0]).toContain(COUNT_LIMIT);
		expect(counts[0]).not.toContain("DISTINCT");
	});

	it("applies the ceiling to a table inheritance root and counts a child alone", async () => {
		expect((await list("/documents?limit=10&page=1")).page).toMatchObject({ count: 10, isTotalCountExact: false, totalCount: CEILING });
		expect((await list("/memos?limit=10&page=1")).page).toMatchObject({ count: 10, isTotalCountExact: true, totalCount: CEILING_DOCUMENT_ROWS.memo, totalPages: 4 });
	});
});
