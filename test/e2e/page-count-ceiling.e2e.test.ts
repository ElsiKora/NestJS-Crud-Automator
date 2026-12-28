import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSource, DataSourceOptions, FindOptionsWhere, Logger } from "typeorm";

import type { ApiServiceBase, IApiBaseEntity } from "../../src/index";
import type { ICeilingFixture } from "./page-count-ceiling";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { In } from "typeorm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";
import { CEILING_BUCKET_ROWS, CEILING_TABLES, createCeilingFixture } from "./page-count-ceiling";

type TItem = { id: string; owner?: { id: string } };
type TPage = { count: number; currentPage: number; isTotalCountExact?: boolean; items: Array<TItem>; totalCount: number; totalPages: number };

const CEILING: number = 10_000;
const TABLE_ROWS: number = CEILING_BUCKET_ROWS.exact + CEILING_BUCKET_ROWS.over;
const COUNT_LIMIT: string = `LIMIT ${String(CEILING + 1)}`;
/** Items 1 to 12,000 carry two "wide" tags each, items 1 to 6,000 two "narrow" ones, so a count of joined rows would exceed the ceiling for both. */
const WIDE_TAGGED_ITEMS: number = 12_000;
const NARROW_TAGGED_ITEMS: number = 6000;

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

const series = (isPostgres: boolean, rows: number): string => (isPostgres ? `(SELECT generate_series(1, ${String(rows)}) AS n) AS numbers` : `(WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter WHERE n < ${String(rows)}) SELECT n FROM counter) AS numbers`);

/**
 * Fills the tables: the first 10,000 rows of the items and the ledger form the bucket "exact" of the north owner, the next 10,001 the bucket "over" of the south owner.
 * @param {DataSource} dataSource - Connected data source
 * @param {boolean} isPostgres - Whether the database is PostgreSQL
 * @returns {Promise<void>} Resolves once the rows are stored
 */
const seed = async (dataSource: DataSource, isPostgres: boolean): Promise<void> => {
	const key = (letter: string): string => `'${letter}' || CAST(100000 + n AS varchar)`;
	const split = (first: string, second: string): string => `CASE WHEN n <= ${String(CEILING_BUCKET_ROWS.exact)} THEN '${first}' ELSE '${second}' END`;
	const instant: string = isPostgres ? "TIMESTAMPTZ '2026-01-01 00:00:00.000123+00' + n * INTERVAL '1 second'" : "strftime('%Y-%m-%d %H:%M:%f', '2026-01-01', '+' || n || ' seconds')";

	await dataSource.query(`INSERT INTO ${CEILING_TABLES.owner} (id, region) VALUES ('north', 'north'), ('south', 'south')`);
	await dataSource.query(`INSERT INTO ${CEILING_TABLES.item} (id, bucket, "ownerId") SELECT ${key("i")}, ${split("exact", "over")}, ${split("north", "south")} FROM ${series(isPostgres, TABLE_ROWS)}`);
	await dataSource.query(`INSERT INTO ${CEILING_TABLES.ledger} (id, "createdAt", bucket, "ownerId") SELECT ${key("l")}, ${instant}, ${split("exact", "over")}, ${split("north", "south")} FROM ${series(isPostgres, TABLE_ROWS)}`);

	for (const [label, rows] of [
		["wide-a", WIDE_TAGGED_ITEMS],
		["wide-b", WIDE_TAGGED_ITEMS],
		["narrow-a", NARROW_TAGGED_ITEMS],
		["narrow-b", NARROW_TAGGED_ITEMS],
	] as const) {
		await dataSource.query(`INSERT INTO ${CEILING_TABLES.tag} (id, label, "itemId") SELECT '${label}' || CAST(n AS varchar), '${label}', ${key("i")} FROM ${series(isPostgres, rows)}`);
	}

	if (isPostgres) {
		await dataSource.query("ANALYZE");
	}
};

describe.each([
	{ instantType: "timestamptz", name: "PostgreSQL", prefix: "Pg" },
	{ instantType: "datetime", name: "SQLite", prefix: "Lite" },
] as const)("the total count ceiling of generated PAGE lists on $name (E2E)", ({ instantType, name, prefix }) => {
	const isPostgres: boolean = name === "PostgreSQL";
	const fixture: ICeilingFixture = createCeilingFixture(prefix, instantType);
	const logger: CeilingStatementLogger = new CeilingStatementLogger();
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer | undefined;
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
		container = isPostgres ? await new PostgreSqlContainer("postgres:17-alpine").start() : undefined;
		const connection: Partial<DataSourceOptions> = container ? { type: "postgres", url: container.getConnectionUri() } : { database: ":memory:", type: "better-sqlite3" };

		const moduleReference = await Test.createTestingModule({
			controllers: fixture.controllers,
			imports: [TypeOrmModule.forRoot({ ...connection, entities: fixture.entities, logger, logging: ["query"], synchronize: true } as DataSourceOptions), TypeOrmModule.forFeature(fixture.entities), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: fixture.providers,
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();
		await seed(app.get<DataSource>(getDataSourceToken()), isPostgres);
	}, 120_000);

	afterEach(() => {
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
});
