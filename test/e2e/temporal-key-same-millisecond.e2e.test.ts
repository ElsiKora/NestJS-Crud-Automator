import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Logger } from "typeorm";
import type { IApiPolicyDocumentRecord, IApiPolicyStatement } from "../../src/index";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule, AuthorizationResolveDefaultPrincipal, EApiAuthorizationPrincipalType, EApiPolicyEffect, EApiPolicySourceType } from "../../src/index";
import { LoggerUtility } from "../../src/utility/logger.utility";
import { createMsKeyBatchController, createMsKeyController, createMsKeyLedgerEntities, createMsKeyService, E2E_MS_KEY_USER, E2eMsKeyAccountEntity, E2eMsKeyGuard } from "./temporal-key-same-millisecond";

type TItem = { account?: { id: string } | null; createdAt: string; id: string; name: string };
type TBatch = { entries: Array<Partial<TItem>>; id: string };
type TPage = { currentPage: number; items: Array<TItem>; totalCount: number };
type TStatement = { parameters: Array<unknown>; query: string };

const PLAIN_TABLE: string = "e2e_ms_key_ledger";
const DAY_TABLE: string = "e2e_ms_key_day_ledger";
const DAY_PARTITION: string = `${DAY_TABLE}_20260101`;
const ACCOUNT_RELATION: string = "e2e_ms_key_accounts";

// Two rows of one id in one millisecond with different accounts, as now() fills a ledger, and a row of another id.
const STORED_ROWS: ReadonlyArray<{ accountId: string; createdAt: string; id: string; name: string }> = [
	{ accountId: "A1", createdAt: "2026-01-01T12:00:07.200100Z", id: "X", name: "P1" },
	{ accountId: "A2", createdAt: "2026-01-01T12:00:07.200900Z", id: "X", name: "P2" },
	{ accountId: "A1", createdAt: "2026-01-01T12:00:08.000000Z", id: "Y", name: "Q" },
];
const ITEMS: ReadonlyArray<TItem> = [
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "X", name: "P1" },
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "X", name: "P2" },
	{ createdAt: "2026-01-01T12:00:08.000Z", id: "Y", name: "Q" },
];
const ACCOUNTS: Readonly<Record<string, string>> = { P1: "A1", P2: "A2", Q: "A1" };
const KEY_PAGE_ALIAS: string = '"crud_automator_key_page"';
const DAY_FILTER: string = "createdAt[operator]=between&createdAt[values]=2026-01-01T00:00:00.000Z&createdAt[values]=2026-01-01T23:59:59.999Z";

/**
 * Records the statements of one request.
 */
class E2eMsKeyStatementLogger implements Logger {
	public isRecording: boolean = false;

	public readonly statements: Array<TStatement> = [];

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

const { batch: PLAIN_BATCH_ENTITY, ledger: PLAIN_ENTITY } = createMsKeyLedgerEntities(PLAIN_TABLE, true);
const { batch: DAY_BATCH_ENTITY, ledger: DAY_ENTITY } = createMsKeyLedgerEntities(DAY_TABLE, false);
const PLAIN_SERVICE = createMsKeyService(PLAIN_ENTITY);
const DAY_SERVICE = createMsKeyService(DAY_ENTITY);
const PLAIN_BATCH_SERVICE = createMsKeyService(PLAIN_BATCH_ENTITY);
const DAY_BATCH_SERVICE = createMsKeyService(DAY_BATCH_ENTITY);

const VARIANTS: ReadonlyArray<{ batchEntity: new () => object; batchService: typeof PLAIN_SERVICE; entity: new () => object; label: string; prefix: string; service: typeof PLAIN_SERVICE; table: string }> = [
	{ batchEntity: PLAIN_BATCH_ENTITY, batchService: PLAIN_BATCH_SERVICE, entity: PLAIN_ENTITY, label: "a plain table", prefix: "plain", service: PLAIN_SERVICE, table: PLAIN_TABLE },
	{ batchEntity: DAY_BATCH_ENTITY, batchService: DAY_BATCH_SERVICE, entity: DAY_ENTITY, label: "a table range-partitioned by UTC day", prefix: "day", service: DAY_SERVICE, table: DAY_TABLE },
];

describe("lists over a (id, createdAt timestamptz) key with two rows of one id in one millisecond on PostgreSQL 17 (E2E)", () => {
	const logger: E2eMsKeyStatementLogger = new E2eMsKeyStatementLogger();
	let allowedAccounts: Array<string> = ["A1", "A2"];
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer;
	let dataSource: DataSource;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	const policy = (namespace: string): Array<IApiPolicyStatement> => [{ Action: [`${namespace}:*`], Condition: { StringEquals: { "resource.accountId": allowedAccounts } }, Effect: EApiPolicyEffect.ALLOW, Resource: [`${namespace}/*`] }];

	const getPage = async (url: string): Promise<TPage> => {
		const response = await fastify.inject({ method: "GET", url });

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);

		return response.json() as TPage;
	};

	/**
	 * Runs one list request and sorts the statements that read the given table into the key page, the count and the row load.
	 * @param {() => Promise<T>} read - The request
	 * @param {string} table - Table the statements read
	 * @returns {Promise<{ count: Array<string>; keyPage: Array<string>; result: T; rows: Array<string> }>} The result and the statements of each kind
	 */
	const recordList = async <T>(read: () => Promise<T>, table: string): Promise<{ count: Array<string>; keyPage: Array<string>; result: T; rows: Array<string> }> => {
		logger.statements.length = 0;
		logger.isRecording = true;
		let result: T;

		try {
			result = await read();
		} finally {
			logger.isRecording = false;
		}

		const statements: Array<string> = logger.statements.map((statement: TStatement): string => statement.query).filter((query: string): boolean => /^\s*SELECT\b/iu.test(query) && query.includes(`"${table}"`));

		return {
			count: statements.filter((query: string): boolean => /\bCOUNT\(/u.test(query)),
			keyPage: statements.filter((query: string): boolean => query.includes(KEY_PAGE_ALIAS)),
			result,
			rows: statements.filter((query: string): boolean => !query.includes(KEY_PAGE_ALIAS) && !/\bCOUNT\(/u.test(query)),
		};
	};

	const withAccounts = (items: ReadonlyArray<TItem>): Array<TItem> => items.map((item: TItem): TItem => ({ ...item, account: { id: ACCOUNTS[item.name] ?? "" } }));

	beforeAll(async () => {
		container = await new PostgreSqlContainer("postgres:17-alpine").start();
		const principal = AuthorizationResolveDefaultPrincipal(E2E_MS_KEY_USER as never);
		const moduleReference = await Test.createTestingModule({
			controllers: VARIANTS.flatMap(({ batchEntity, batchService, entity, prefix, service }) => [
				createMsKeyBatchController({ entity: batchEntity, include: { entries: {} }, path: `${prefix}-batches`, service: batchService }),
				createMsKeyController({ entity, path: `${prefix}-entries`, service }),
				createMsKeyController({ entity, include: { account: true }, path: `${prefix}-reference-entries`, service }),
				createMsKeyController({ entity, include: { account: {} }, path: `${prefix}-joined-entries`, service }),
				createMsKeyController({ entity, namespace: `mskey:${prefix}`, path: `${prefix}-scoped-entries`, service }),
			]),
			imports: [
				TypeOrmModule.forRoot({ dropSchema: true, entities: [E2eMsKeyAccountEntity, PLAIN_BATCH_ENTITY, PLAIN_ENTITY, DAY_BATCH_ENTITY, DAY_ENTITY], logger, logging: ["query"], synchronize: true, type: "postgres", url: container.getConnectionUri() }),
				TypeOrmModule.forFeature([PLAIN_BATCH_ENTITY, PLAIN_ENTITY, DAY_BATCH_ENTITY, DAY_ENTITY]),
				ApiSubscriberModule,
				ApiAuthorizationModule.forRoot({
					iam: {
						attachmentSources: [{ getAttachments: async () => await Promise.resolve({ attachments: VARIANTS.map(({ prefix }) => ({ policyId: `mskey-${prefix}`, principalId: principal.id, principalType: EApiAuthorizationPrincipalType.USER })), boundaries: [] }) }],
						documentSources: [
							{
								getDocumentsByIds: async (ids: ReadonlyArray<string>): Promise<ReadonlyArray<IApiPolicyDocumentRecord>> => await Promise.resolve(VARIANTS.filter(({ prefix }) => ids.includes(`mskey-${prefix}`)).map(({ prefix }) => ({ document: { Statement: policy(`mskey:${prefix}`), Version: "2012-10-17" }, id: `mskey-${prefix}`, namespace: `mskey:${prefix}`, sourceType: EApiPolicySourceType.DATABASE, version: "1" }))),
							},
						],
					},
					principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user as never) },
				} as never),
			],
			providers: [PLAIN_SERVICE, DAY_SERVICE, PLAIN_BATCH_SERVICE, DAY_BATCH_SERVICE, E2eMsKeyGuard],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		dataSource = app.get<DataSource>(getDataSourceToken());
		fastify = app.getHttpAdapter().getInstance();

		await dataSource.query(`CREATE TABLE ${DAY_TABLE} ("createdAt" timestamptz NOT NULL DEFAULT now(), id varchar NOT NULL, "accountId" varchar, "batchId" varchar, name varchar NOT NULL, PRIMARY KEY (id, "createdAt")) PARTITION BY RANGE ("createdAt")`);
		await dataSource.query(`CREATE TABLE ${DAY_TABLE}_20251231 PARTITION OF ${DAY_TABLE} FOR VALUES FROM ('2025-12-31 00:00:00+00') TO ('2026-01-01 00:00:00+00')`);
		await dataSource.query(`CREATE TABLE ${DAY_PARTITION} PARTITION OF ${DAY_TABLE} FOR VALUES FROM ('2026-01-01 00:00:00+00') TO ('2026-01-02 00:00:00+00')`);
		await dataSource.query(`INSERT INTO ${ACCOUNT_RELATION} (id, label) VALUES ('A1', 'first'), ('A2', 'second')`);

		for (const { table } of VARIANTS) {
			// B1 holds every row, the pair included; B2 holds none.
			await dataSource.query(`INSERT INTO ${table}_batches (id) VALUES ('B1'), ('B2')`);

			for (const { accountId, createdAt, id, name } of STORED_ROWS) {
				await dataSource.query(`INSERT INTO ${table} (id, "createdAt", "accountId", "batchId", name) VALUES ($1, $2::timestamptz, $3, 'B1', $4)`, [id, createdAt, accountId, name]);
			}
		}
	}, 120_000);

	beforeEach(() => {
		allowedAccounts = ["A1", "A2"];
	});

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	it("stores the day ledger's rows in the partition of their UTC day", async () => {
		expect(await dataSource.query(`SELECT name FROM ${DAY_PARTITION} ORDER BY name`)).toEqual([{ name: "P1" }, { name: "P2" }, { name: "Q" }]);
	});

	describe.each(VARIANTS)("on $label", ({ prefix, table }) => {
		it("PAGE lists both rows of the millisecond, and totalCount agrees with the items", async () => {
			expect(await getPage(`/${prefix}-entries?limit=10&page=1`)).toMatchObject({ items: ITEMS, totalCount: 3 });
		});

		it.each([
			["without a relation", "entries", false],
			["with a reference read from the join columns", "reference-entries", true],
			["with a reference read through the join", "joined-entries", true],
			["scoped by IAM through the account", "scoped-entries", false],
		] as const)("PAGE walks one row per page %s, each row once, with totalCount 3 on every page", async (_label, route, hasAccount) => {
			const pages: Array<TPage> = [];

			for (const page of [1, 2, 3, 4]) {
				pages.push(await getPage(`/${prefix}-${route}?limit=1&page=${String(page)}`));
			}

			expect(pages.flatMap((page: TPage): Array<TItem> => page.items)).toMatchObject(hasAccount ? withAccounts(ITEMS) : ITEMS);
			expect(pages.map((page: TPage): number => page.totalCount)).toEqual([3, 3, 3, 3]);
		});

		it.each([
			["a reference read from the join columns", "reference-entries"],
			["a reference read through the join", "joined-entries"],
		])("GET_LIST answers each row with its own account through %s", async (_label, route) => {
			expect(await getPage(`/${prefix}-${route}?limit=10&page=1`)).toMatchObject({ items: withAccounts(ITEMS), totalCount: 3 });
		});

		describe("a batch that holds both rows of the millisecond through a one-to-many include", () => {
			// The include is published as references, each the ledger's whole primary key, so the two rows of the millisecond send the same reference twice.
			const references = (batch: TBatch): Array<string> => batch.entries.map((entry: Partial<TItem>): string => `${String(entry.id)}@${String(entry.createdAt)}`).toSorted();
			const ROW_REFERENCES: ReadonlyArray<string> = ["X@2026-01-01T12:00:07.200Z", "X@2026-01-01T12:00:07.200Z", "Y@2026-01-01T12:00:08.000Z"];

			it("GET answers every row of the batch", async () => {
				const response = await fastify.inject({ method: "GET", url: `/${prefix}-batches/B1` });

				expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);
				expect(references(response.json() as TBatch)).toEqual(ROW_REFERENCES);
			});

			it.each([
				["a page of one batch", "limit=1&page=1"],
				["a page of every batch", "limit=10&page=1"],
			])("PAGE answers every row of the batch on %s, with totalCount 2", async (_label, query) => {
				const page = (await getPage(`/${prefix}-batches?${query}`)) as unknown as { items: Array<TBatch>; totalCount: number };

				expect(page.totalCount).toBe(2);
				expect(page.items[0]?.id).toBe("B1");
				expect(references(page.items[0] as TBatch)).toEqual(ROW_REFERENCES);
				expect(page.items.slice(1).map((batch: TBatch): number => batch.entries.length)).toEqual(page.items.length > 1 ? [0] : []);
			});
		});

		it.each([
			["a reference read from the join columns", "reference-entries"],
			["a reference read through the join", "joined-entries"],
		])("joins the account of %s only in the statement that loads the rows, with the same items and totalCount", async (_label, route) => {
			const { count, keyPage, result, rows } = await recordList(async (): Promise<TPage> => await getPage(`/${prefix}-${route}?limit=2&page=1`), table);

			expect(result).toMatchObject({ items: withAccounts(ITEMS.slice(0, 2)), totalCount: 3 });
			expect(keyPage).toHaveLength(1);
			expect(count).toHaveLength(1);
			expect(rows).toHaveLength(1);
			expect(keyPage[0]).not.toContain(`"${ACCOUNT_RELATION}"`);
			expect(count[0]).not.toContain(`"${ACCOUNT_RELATION}"`);
			expect(rows[0]).toContain(`LEFT JOIN "${ACCOUNT_RELATION}"`);
		});

		it("keeps the account join a relation filter needs in the key page and the count, and lists only the filtered row", async () => {
			const { count, keyPage, result } = await recordList(async (): Promise<TPage> => await getPage(`/${prefix}-reference-entries?limit=10&page=1&account.id[operator]=eq&account.id[value]=A2`), table);

			expect(result).toMatchObject({ items: withAccounts([ITEMS[1] as TItem]), totalCount: 1 });
			expect(keyPage[0]).toContain(`JOIN "${ACCOUNT_RELATION}"`);
			expect(count[0]).toContain(`JOIN "${ACCOUNT_RELATION}"`);
		});

		it("keeps the account join an IAM scope over the account needs in the key page and the count", async () => {
			allowedAccounts = ["A2"];

			const { count, keyPage, result } = await recordList(async (): Promise<TPage> => await getPage(`/${prefix}-scoped-entries?limit=10&page=1`), table);

			expect(result).toMatchObject({ items: [ITEMS[1]], totalCount: 1 });
			expect(keyPage[0]).toContain(`JOIN "${ACCOUNT_RELATION}"`);
			expect(count[0]).toContain(`JOIN "${ACCOUNT_RELATION}"`);
		});

		it("orders a service page by a to-one relation through a join of the key page alone", async () => {
			const service = app?.get(VARIANTS.find((variant) => variant.prefix === prefix)?.service as typeof PLAIN_SERVICE) as unknown as { getList: (properties: object) => Promise<{ items: Array<TItem>; totalCount: number }> };
			const { count, keyPage, result } = await recordList(async () => await service.getList({ order: { account: { label: "DESC" }, name: "ASC" }, relations: { account: true }, skip: 0, take: 2 }), table);

			// Account A2 ("second") sorts first, then the rows of account A1 ("first") by name.
			expect(result.items.map((item: TItem): string => item.name)).toEqual(["P2", "P1"]);
			expect(result.totalCount).toBe(3);
			expect(keyPage[0]).toContain(`LEFT JOIN "${ACCOUNT_RELATION}"`);
			expect(count[0]).not.toContain(`"${ACCOUNT_RELATION}"`);
		});

		it("still refuses a service page ordered through a to-many relation", async () => {
			const service = app?.get(VARIANTS.find((variant) => variant.prefix === prefix)?.batchService as typeof PLAIN_SERVICE) as unknown as { getList: (properties: object) => Promise<unknown> };

			const error = vi.spyOn(LoggerUtility.prototype, "error").mockImplementation((): void => undefined);

			try {
				await expect(service.getList({ order: { entries: { name: "ASC" } }, relations: { entries: true }, skip: 0, take: 2 })).rejects.toThrow("FETCHING_LIST_ERROR");
				expect(error).toHaveBeenCalledWith(expect.stringContaining('cannot order by to-many relation path "entries"'));
			} finally {
				error.mockRestore();
			}
		});

		it("joins the one-to-many entries of a batch page only in the statement that loads the rows, with the same totalCount", async () => {
			const { count, keyPage, result, rows } = await recordList(async (): Promise<TPage> => await getPage(`/${prefix}-batches?limit=1&page=1`), `${table}_batches`);

			expect(result.totalCount).toBe(2);
			expect(keyPage[0]).not.toContain(`"${table}"`);
			expect(count[0]).not.toContain(`"${table}"`);
			expect(rows[0]).toContain(`LEFT JOIN "${table}"`);
		});

		it("an IAM-scoped list keeps both rows of the millisecond, and only the row of an allowed account", async () => {
			expect(await getPage(`/${prefix}-scoped-entries?limit=10&page=1`)).toMatchObject({ items: ITEMS, totalCount: 3 });

			allowedAccounts = ["A2"];

			expect(await getPage(`/${prefix}-scoped-entries?limit=10&page=1`)).toMatchObject({ items: [ITEMS[1]], totalCount: 1 });
		});

		it.runIf(table === DAY_TABLE).each([
			["without a relation", "entries"],
			["with a reference read from the join columns", "reference-entries"],
			["with a reference read through the join", "joined-entries"],
			["scoped by IAM through the account", "scoped-entries"],
		])("a list filtered to one UTC day %s scans only that day's partition", async (_label, route) => {
			logger.statements.length = 0;
			logger.isRecording = true;
			let page: TPage;

			try {
				page = await getPage(`/${prefix}-${route}?limit=10&page=1&${DAY_FILTER}`);
			} finally {
				logger.isRecording = false;
			}

			const statements: Array<TStatement> = logger.statements.filter((statement: TStatement): boolean => /^\s*SELECT\b/iu.test(statement.query) && statement.query.includes(`"${DAY_TABLE}"`));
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
