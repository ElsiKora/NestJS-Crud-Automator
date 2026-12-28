import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Logger } from "typeorm";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";
import { createRequiredReferenceController, createRequiredReferenceLedgerEntity, createRequiredReferenceService, E2eRequiredReferenceCurrencyEntity } from "./temporal-key-required-reference";

type TItem = { createdAt: string; currency?: { id: string }; id: string; name: string; settlementCurrency?: { id: string } };
type TPage = { items: Array<TItem>; totalCount: number };

const PLAIN_TABLE: string = "e2e_required_reference_ledger";
const DAY_TABLE: string = "e2e_required_reference_day_ledger";
const DAY_PARTITION: string = `${DAY_TABLE}_20260101`;
const CURRENCY_TABLE: string = "e2e_required_reference_currencies";
const KEY_PAGE_ALIAS: string = '"crud_automator_key_page"';
const DAY_FILTER: string = "createdAt[operator]=between&createdAt[values]=2026-01-01T00:00:00.000Z&createdAt[values]=2026-01-01T23:59:59.999Z";

// Two rows of one id in one millisecond with different currencies, as now() fills a ledger, and a row of another id.
const STORED_ROWS: ReadonlyArray<{ createdAt: string; currencyId: string; id: string; name: string }> = [
	{ createdAt: "2026-01-01T12:00:07.200100Z", currencyId: "EUR", id: "X", name: "P1" },
	{ createdAt: "2026-01-01T12:00:07.200900Z", currencyId: "USD", id: "X", name: "P2" },
	{ createdAt: "2026-01-01T12:00:08.000000Z", currencyId: "EUR", id: "Y", name: "Q" },
];

/**
 * Records the statements of one request.
 */
class E2eRequiredReferenceStatementLogger implements Logger {
	public isRecording: boolean = false;

	public readonly statements: Array<{ parameters: Array<unknown>; query: string }> = [];

	public log(): void {}

	public logMigration(): void {}

	public logQuery(query: string, parameters?: Array<unknown>): void {
		if (this.isRecording) {
			this.statements.push({ parameters: parameters ?? [], query });
		}
	}

	public logQueryError(): void {}

	public logQuerySlow(): void {}

	public logSchemaBuild(): void {}
}

/**
 * Collects the name of every relation a PostgreSQL JSON plan scans.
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

const PLAIN_ENTITY = createRequiredReferenceLedgerEntity(PLAIN_TABLE, true);
const DAY_ENTITY = createRequiredReferenceLedgerEntity(DAY_TABLE, false);
const PLAIN_SERVICE = createRequiredReferenceService(PLAIN_ENTITY);
const DAY_SERVICE = createRequiredReferenceService(DAY_ENTITY);

const VARIANTS: ReadonlyArray<{ entity: new () => object; label: string; prefix: string; service: typeof PLAIN_SERVICE; table: string }> = [
	{ entity: PLAIN_ENTITY, label: "a plain table", prefix: "plain", service: PLAIN_SERVICE, table: PLAIN_TABLE },
	{ entity: DAY_ENTITY, label: "a table range-partitioned by UTC day", prefix: "day", service: DAY_SERVICE, table: DAY_TABLE },
];

describe("key pages over a microsecond-key ledger with required references on PostgreSQL 17 (E2E)", () => {
	const logger: E2eRequiredReferenceStatementLogger = new E2eRequiredReferenceStatementLogger();
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer;
	let dataSource: DataSource;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	/**
	 * Runs one list request and sorts the statements that read the ledger into the key page, the count and the row load.
	 * @param {string} url - The request
	 * @param {string} table - Table of the ledger
	 * @returns {Promise<{ count: Array<string>; keyPage: Array<string>; page: TPage; rows: Array<string>; statements: Array<{ parameters: Array<unknown>; query: string }> }>} The page and the statements of each kind
	 */
	const recordList = async (url: string, table: string): Promise<{ count: Array<string>; keyPage: Array<string>; page: TPage; rows: Array<string>; statements: Array<{ parameters: Array<unknown>; query: string }> }> => {
		logger.statements.length = 0;
		logger.isRecording = true;
		let response: { json: () => unknown; statusCode: number };

		try {
			response = await fastify.inject({ method: "GET", url });
		} finally {
			logger.isRecording = false;
		}

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);

		const statements = logger.statements.filter((statement: { query: string }): boolean => /^\s*SELECT\b/iu.test(statement.query) && statement.query.includes(`"${table}"`));
		const queries: Array<string> = statements.map((statement: { query: string }): string => statement.query);

		return {
			count: queries.filter((query: string): boolean => /\bCOUNT\(/u.test(query)),
			keyPage: queries.filter((query: string): boolean => query.includes(KEY_PAGE_ALIAS)),
			page: response.json() as TPage,
			rows: queries.filter((query: string): boolean => !query.includes(KEY_PAGE_ALIAS) && !/\bCOUNT\(/u.test(query)),
			statements,
		};
	};

	beforeAll(async () => {
		container = await new PostgreSqlContainer("postgres:17-alpine").start();
		const moduleReference = await Test.createTestingModule({
			controllers: VARIANTS.flatMap(({ entity, prefix, service }) => [createRequiredReferenceController({ entity, path: `${prefix}-currency-entries`, relation: "currency", service }), createRequiredReferenceController({ entity, path: `${prefix}-settlement-entries`, relation: "settlementCurrency", service })]),
			imports: [TypeOrmModule.forRoot({ dropSchema: true, entities: [E2eRequiredReferenceCurrencyEntity, PLAIN_ENTITY, DAY_ENTITY], logger, logging: ["query"], synchronize: true, type: "postgres", url: container.getConnectionUri() }), TypeOrmModule.forFeature([PLAIN_ENTITY, DAY_ENTITY]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [PLAIN_SERVICE, DAY_SERVICE],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		dataSource = app.get<DataSource>(getDataSourceToken());
		fastify = app.getHttpAdapter().getInstance();

		await dataSource.query(`CREATE TABLE ${DAY_TABLE} ("createdAt" timestamptz NOT NULL DEFAULT now(), id varchar NOT NULL, "currencyId" varchar NOT NULL REFERENCES ${CURRENCY_TABLE} (id), "settlementCurrencyId" varchar NOT NULL REFERENCES ${CURRENCY_TABLE} (id) DEFERRABLE INITIALLY DEFERRED, name varchar NOT NULL, PRIMARY KEY (id, "createdAt")) PARTITION BY RANGE ("createdAt")`);
		await dataSource.query(`CREATE TABLE ${DAY_TABLE}_20251231 PARTITION OF ${DAY_TABLE} FOR VALUES FROM ('2025-12-31 00:00:00+00') TO ('2026-01-01 00:00:00+00')`);
		await dataSource.query(`CREATE TABLE ${DAY_PARTITION} PARTITION OF ${DAY_TABLE} FOR VALUES FROM ('2026-01-01 00:00:00+00') TO ('2026-01-02 00:00:00+00')`);
		await dataSource.query(`INSERT INTO ${CURRENCY_TABLE} (id, label) VALUES ('EUR', 'euro'), ('USD', 'dollar')`);

		for (const { table } of VARIANTS) {
			for (const { createdAt, currencyId, id, name } of STORED_ROWS) {
				await dataSource.query(`INSERT INTO ${table} (id, "createdAt", "currencyId", "settlementCurrencyId", name) VALUES ($1, $2::timestamptz, $3, $3, $4)`, [id, createdAt, currencyId, name]);
			}
		}
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	it("backs both references with foreign keys, the settlement one deferrable", async () => {
		const constraints: Array<{ deferrable: boolean; table: string }> = (await dataSource.query(`SELECT conrelid::regclass::text AS table, condeferrable AS deferrable FROM pg_constraint WHERE contype = 'f' AND confrelid = '${CURRENCY_TABLE}'::regclass ORDER BY 1, 2`)) as Array<{ deferrable: boolean; table: string }>;

		expect(constraints.filter((constraint: { table: string }): boolean => constraint.table === PLAIN_TABLE || constraint.table === DAY_TABLE)).toEqual([
			{ deferrable: false, table: DAY_TABLE },
			{ deferrable: true, table: DAY_TABLE },
			{ deferrable: false, table: PLAIN_TABLE },
			{ deferrable: true, table: PLAIN_TABLE },
		]);
	});

	describe.each(VARIANTS)("on $label", ({ prefix, table }) => {
		it("joins a required reference behind an immediate foreign key only in the statement that loads the rows, with the same items and totalCount", async () => {
			// Full pages: a page that is not full shows its total without a count statement.
			for (const [query, names] of [
				["limit=3&page=1", ["P1", "P2", "Q"]],
				["limit=1&page=2", ["P2"]],
			] as const) {
				const { count, keyPage, page, rows } = await recordList(`/${prefix}-currency-entries?${query}`, table);

				expect(page.totalCount).toBe(3);
				expect(page.items).toEqual(
					names.map((name: string): TItem => {
						const row = STORED_ROWS.find((stored: { name: string }): boolean => stored.name === name);

						return { createdAt: `${String(row?.createdAt.slice(0, 23))}Z`, currency: { id: String(row?.currencyId) }, id: String(row?.id), name };
					}),
				);
				expect(keyPage).toHaveLength(1);
				expect(count).toHaveLength(1);
				expect(rows).toHaveLength(1);
				expect(keyPage[0]).not.toContain("JOIN");
				expect(count[0]).not.toContain("JOIN");
				expect(rows[0]).toContain(`INNER JOIN "${CURRENCY_TABLE}"`);
			}
		});

		it("keeps the join of a required reference behind a deferrable foreign key in the key page and the count", async () => {
			const { count, keyPage, page, rows } = await recordList(`/${prefix}-settlement-entries?limit=3&page=1`, table);

			expect(page.totalCount).toBe(3);
			expect(page.items.map((item: TItem): string => `${item.name}:${String(item.settlementCurrency?.id)}`)).toEqual(["P1:EUR", "P2:USD", "Q:EUR"]);
			expect(keyPage[0]).toContain(`INNER JOIN "${CURRENCY_TABLE}"`);
			expect(count[0]).toContain(`INNER JOIN "${CURRENCY_TABLE}"`);
			expect(rows[0]).toContain(`INNER JOIN "${CURRENCY_TABLE}"`);
		});

		it.runIf(table === DAY_TABLE).each([["currency-entries"], ["settlement-entries"]])("a list of %s filtered to one UTC day scans only that day's partition", async (route) => {
			const { page, statements } = await recordList(`/${prefix}-${route}?limit=3&page=1&${DAY_FILTER}`, table);
			const relations: Set<string> = new Set<string>();

			for (const statement of statements) {
				const plans: Array<{ "QUERY PLAN": unknown }> = (await dataSource.query(`EXPLAIN (FORMAT JSON) ${statement.query}`, statement.parameters)) as Array<{ "QUERY PLAN": unknown }>;

				collectRelations(
					plans.map((plan: { "QUERY PLAN": unknown }): unknown => plan["QUERY PLAN"]),
					relations,
				);
			}

			expect(page.totalCount).toBe(3);
			expect(statements.length).toBeGreaterThan(0);
			expect([...relations].filter((relation: string): boolean => relation.startsWith(DAY_TABLE))).toEqual([DAY_PARTITION]);
		});
	});
});
