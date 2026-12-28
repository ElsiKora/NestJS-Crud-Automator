import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSource, FindOptionsWhere, Logger, Repository } from "typeorm";

import type { IApiPolicyDocumentRecord, IApiPolicyStatement } from "../../src/index";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, getRepositoryToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Between, Equal, In, MoreThanOrEqual } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule, AuthorizationResolveDefaultPrincipal, EApiAuthorizationPrincipalType, EApiPolicyEffect, EApiPolicySourceType } from "../../src/index";

import { E2E_PARTITION_CONTROLLERS, E2E_PARTITION_DDL, E2E_PARTITION_POLICY_NAMESPACE, E2ePartitionAccountEntity, E2ePartitionAuthGuard, E2ePartitionEntryEntity, E2ePartitionEntryService, E2ePartitionRequiredEntryEntity, E2ePartitionRequiredEntryService, E2ePartitionTransactionEntity } from "./join-column-bound";

type TExplainNode = { Plans?: Array<TExplainNode>; "Relation Name"?: string };
type TStatement = { parameters: Array<unknown>; query: string };

interface IFixtureEntry {
	account?: string;
	id: string;
	state?: string;
	transactionCreatedAt: null | string;
}

const ACCOUNTS: Readonly<Record<string, string>> = { main: "a0000000-0000-4000-8000-000000000001", side: "a0000000-0000-4000-8000-000000000002" };
const DAY_TWO: ReadonlyArray<string> = ["2026-01-02T00:00:00.000Z", "2026-01-02T23:59:59.999Z"];
const TRANSACTION_KINDS: ReadonlyArray<{ account: string; state: string }> = [
	{ account: "main", state: "posted" },
	{ account: "main", state: "pending" },
	{ account: "side", state: "posted" },
];

const statements: Array<TStatement> = [];

const hex = (value: number): string => value.toString(16).padStart(12, "0");
const transactionId = (day: number, kind: number): string => `b0000000-0000-4000-8000-${hex(day * 10 + kind)}`;
const instant = (day: number, kind: number): string => `2026-01-0${String(day)}T0${String(kind + 1)}:15:30.250Z`;

// Every transaction has an entry on its own day and one on the next, so an entry's day never tells its transaction's day.
const FIXTURE: ReadonlyArray<IFixtureEntry> = [
	...[1, 2, 3].flatMap((day: number): Array<IFixtureEntry> => TRANSACTION_KINDS.flatMap(({ account, state }: { account: string; state: string }, kind: number): Array<IFixtureEntry> => [{ account, id: `c0000000-0000-4000-8000-${hex(day * 100 + kind * 10)}`, state, transactionCreatedAt: instant(day, kind) }, ...(day < 3 ? [{ account, id: `c0000000-0000-4000-8000-${hex(day * 100 + kind * 10 + 1)}`, state, transactionCreatedAt: instant(day, kind) }] : [])])),
	{ id: "c0000000-0000-4000-8000-00000000ffff", transactionCreatedAt: null },
	// Names a day-two transaction that does not exist.
	{ id: "c0000000-0000-4000-8000-00000000fffe", transactionCreatedAt: "2026-01-02T12:00:00.000Z" },
];

const isDayTwo = (entry: IFixtureEntry): boolean => entry.transactionCreatedAt?.startsWith("2026-01-02") === true;

const collectRelations = (node: TExplainNode, relations: Set<string>): Set<string> => {
	if (node["Relation Name"]) {
		relations.add(node["Relation Name"]);
	}

	for (const child of node.Plans ?? []) {
		collectRelations(child, relations);
	}

	return relations;
};

describe("Join column bounds copied onto a partitioned target on PostgreSQL 17 (E2E)", () => {
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer | undefined;
	let dataSource: DataSource;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
	let policy: Array<IApiPolicyStatement> = [];
	let repository: Repository<E2ePartitionEntryEntity>;

	const logger: Logger = {
		log: (): void => undefined,
		logMigration: (): void => undefined,
		logQuery: (query: string, parameters?: Array<unknown>): void => {
			statements.push({ parameters: parameters ?? [], query });
		},
		logQueryError: (): void => undefined,
		logQuerySlow: (): void => undefined,
		logSchemaBuild: (): void => undefined,
	};

	// The transaction partitions every SELECT of the recorded statements reads.
	const explainTransactions = async (recorded: ReadonlyArray<TStatement>): Promise<Array<string>> => {
		const relations: Set<string> = new Set<string>();
		const reads: Array<TStatement> = recorded.filter(({ query }: TStatement): boolean => query.startsWith("SELECT") && query.includes("e2e_partition_transactions"));

		expect(reads.length).toBeGreaterThan(0);

		for (const { parameters, query } of reads) {
			const [{ "QUERY PLAN": plans }] = (await dataSource.query(`EXPLAIN (FORMAT JSON) ${query}`, parameters)) as [{ "QUERY PLAN": Array<{ Plan: TExplainNode }> }];

			for (const { Plan: plan } of plans) {
				collectRelations(plan, relations);
			}
		}

		return [...relations].filter((relation: string): boolean => relation.startsWith("e2e_partition_transactions")).toSorted();
	};

	const list = async (path: string, query: string): Promise<{ ids: Array<string>; partitions: Array<string> }> => {
		statements.length = 0;
		const response = await fastify.inject({ method: "GET", url: `/${path}?limit=100&page=1&${query}` });

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);
		const recorded: Array<TStatement> = [...statements];
		const ids: Array<string> = (response.json() as { items: Array<{ id: string }> }).items.map(({ id }: { id: string }): string => id);

		return { ids: ids.toSorted(), partitions: await explainTransactions(recorded) };
	};

	// The same read straight through the repository, which copies no bound.
	const listUnbound = async (where: FindOptionsWhere<E2ePartitionEntryEntity>): Promise<{ ids: Array<string>; partitions: Array<string> }> => {
		statements.length = 0;
		const rows: Array<E2ePartitionEntryEntity> = await repository.find({ where });
		const recorded: Array<TStatement> = [...statements];

		return { ids: rows.map(({ id }: E2ePartitionEntryEntity): string => id).toSorted(), partitions: await explainTransactions(recorded) };
	};

	const expected = (predicate: (entry: IFixtureEntry) => boolean): Array<string> =>
		FIXTURE.filter(predicate)
			.map(({ id }: IFixtureEntry): string => id)
			.toSorted();

	beforeAll(async () => {
		container = await new PostgreSqlContainer("postgres:17-alpine").start();
		const moduleReference = await Test.createTestingModule({
			controllers: [...E2E_PARTITION_CONTROLLERS],
			imports: [
				TypeOrmModule.forRoot({ entities: [E2ePartitionAccountEntity, E2ePartitionEntryEntity, E2ePartitionRequiredEntryEntity, E2ePartitionTransactionEntity], logger, synchronize: true, type: "postgres", url: container.getConnectionUri() }),
				TypeOrmModule.forFeature([E2ePartitionEntryEntity, E2ePartitionRequiredEntryEntity]),
				ApiAuthorizationModule.forRoot({
					iam: {
						attachmentSources: [{ getAttachments: async () => await Promise.resolve({ attachments: [{ policyId: "partition-policy", principalId: "user-1", principalType: EApiAuthorizationPrincipalType.USER }], boundaries: [] }) }],
						documentSources: [
							{
								getDocumentsByIds: async (ids: ReadonlyArray<string>): Promise<ReadonlyArray<IApiPolicyDocumentRecord>> => await Promise.resolve(ids.includes("partition-policy") ? [{ document: { Statement: policy, Version: "2012-10-17" }, id: "partition-policy", namespace: E2E_PARTITION_POLICY_NAMESPACE, sourceType: EApiPolicySourceType.DATABASE, version: "1" }] : []),
							},
						],
					},
					principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user) },
				}),
				ApiSubscriberModule,
			],
			providers: [E2ePartitionAuthGuard, E2ePartitionEntryService, E2ePartitionRequiredEntryService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		dataSource = app.get<DataSource>(getDataSourceToken());

		for (const ddl of E2E_PARTITION_DDL) {
			await dataSource.query(ddl);
		}

		await app.init();
		fastify = app.getHttpAdapter().getInstance();
		repository = app.get(getRepositoryToken(E2ePartitionEntryEntity));

		await dataSource.getRepository(E2ePartitionAccountEntity).save(Object.entries(ACCOUNTS).map(([code, id]: [string, string]) => ({ code, id })));

		for (const day of [1, 2, 3]) {
			for (const [kind, { account, state }] of TRANSACTION_KINDS.entries()) {
				await dataSource.query(`INSERT INTO e2e_partition_transactions (id, "createdAt", "accountId", state) VALUES ($1, $2, $3, $4)`, [transactionId(day, kind), instant(day, kind), ACCOUNTS[account], state]);
			}
		}

		for (const entry of FIXTURE) {
			const match: RegExpExecArray | null = /^2026-01-0(\d)T0(\d)/.exec(entry.transactionCreatedAt ?? "");
			const day: number = match ? Number(match[1]) : 2;
			const created: string = entry.id.endsWith("1") ? `2026-01-0${String(day + 1)}T20:00:00.000Z` : `2026-01-0${String(day)}T21:00:00.000Z`;
			const reference: null | string = match && entry.state ? transactionId(day, Number(match[2]) - 1) : entry.transactionCreatedAt ? "dddddddd-dddd-4ddd-8ddd-dddddddddddd" : null;

			await dataSource.query(`INSERT INTO e2e_partition_entries (id, "createdAt", amount, "transactionId", "transactionCreatedAt") VALUES ($1, $2, 1, $3, $4)`, [entry.id, created, reference, entry.transactionCreatedAt]);
		}
	}, 240_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	it("reads the day-two transaction partition only for a range on the join column and a condition through the join", async () => {
		const range: string = `transactionCreatedAt[operator]=between&transactionCreatedAt[values]=${String(DAY_TWO[0])}&transactionCreatedAt[values]=${String(DAY_TWO[1])}`;
		const bound = await list("partition-entries", `${range}&transaction.state[operator]=eq&transaction.state[value]=posted`);
		const unbound = await listUnbound({ transaction: { state: "posted" }, transactionCreatedAt: Between(new Date(String(DAY_TWO[0])), new Date(String(DAY_TWO[1]))) });

		expect(bound.ids).toEqual(expected((entry: IFixtureEntry): boolean => isDayTwo(entry) && entry.state === "posted"));
		expect(bound.ids).toEqual(unbound.ids);
		expect(bound.partitions).toEqual(["e2e_partition_transactions_d2"]);
		expect(unbound.partitions).toEqual(["e2e_partition_transactions_d1", "e2e_partition_transactions_d2", "e2e_partition_transactions_d3"]);
	});

	it("skips the partitions below a lower bound on the join column", async () => {
		const from: string = "2026-01-02T00:00:00.000Z";
		const bound = await list("partition-entries", `transactionCreatedAt[operator]=gte&transactionCreatedAt[value]=${from}&transaction.state[operator]=eq&transaction.state[value]=posted`);
		const unbound = await listUnbound({ transaction: { state: "posted" }, transactionCreatedAt: MoreThanOrEqual(new Date(from)) });

		expect(bound.ids).toEqual(expected((entry: IFixtureEntry): boolean => entry.transactionCreatedAt !== null && entry.transactionCreatedAt >= from && entry.state === "posted"));
		expect(bound.ids).toEqual(unbound.ids);
		expect(bound.partitions).toEqual(["e2e_partition_transactions_d2", "e2e_partition_transactions_d3"]);
	});

	it("reads the partition of an equal join column inside a relation filter subquery", async () => {
		const value: string = instant(2, 0);
		const bound = await list("partition-entries", `transactionCreatedAt[operator]=eq&transactionCreatedAt[value]=${value}&transaction.account.code[operator]=eq&transaction.account.code[value]=main`);
		const unbound = await listUnbound({ transaction: { account: { code: "main" } }, transactionCreatedAt: Equal(new Date(value)) });

		expect(bound.ids).toEqual(expected((entry: IFixtureEntry): boolean => entry.transactionCreatedAt === value && entry.account === "main"));
		expect(bound.ids).toEqual(unbound.ids);
		expect(bound.partitions).toEqual(["e2e_partition_transactions_d2"]);
	});

	it("reads the day-two partition for a range inside a relation filter subquery", async () => {
		const bound = await list("partition-entries", `transactionCreatedAt[operator]=between&transactionCreatedAt[values]=${String(DAY_TWO[0])}&transactionCreatedAt[values]=${String(DAY_TWO[1])}&transaction.account.code[operator]=eq&transaction.account.code[value]=side`);
		const unbound = await listUnbound({ transaction: { account: { code: "side" } }, transactionCreatedAt: Between(new Date(String(DAY_TWO[0])), new Date(String(DAY_TWO[1]))) });

		expect(bound.ids).toEqual(expected((entry: IFixtureEntry): boolean => isDayTwo(entry) && entry.account === "side"));
		expect(bound.ids).toEqual(unbound.ids);
		expect(bound.partitions).toEqual(["e2e_partition_transactions_d2"]);
	});

	it("reads the day-two partition for an IAM scope that bounds the join column and reaches through the join", async () => {
		policy = [
			{
				Action: [`${E2E_PARTITION_POLICY_NAMESPACE}:*`],
				Condition: { DateGreaterThanEquals: { "resource.transactionCreatedAt": "2026-01-02T00:00:00Z" }, DateLessThan: { "resource.transactionCreatedAt": "2026-01-03T00:00:00Z" }, StringEquals: { "resource.transactionState": "pending" } },
				Effect: EApiPolicyEffect.ALLOW,
				Resource: ["partition:entry/*"],
			},
		];
		const scoped = await list("partition-entries-scoped", "");
		const filtered = await list("partition-entries-scoped", "transaction.account.code[operator]=eq&transaction.account.code[value]=main");

		expect(scoped.ids).toEqual(expected((entry: IFixtureEntry): boolean => isDayTwo(entry) && entry.state === "pending"));
		expect(scoped.partitions).toEqual(["e2e_partition_transactions_d2"]);
		expect(filtered.ids).toEqual(scoped.ids);
		expect(filtered.partitions).toEqual(["e2e_partition_transactions_d2"]);
	});

	it("reads the day-two partition when only one branch of an OR names a required relation, as two grants of one actor do", async () => {
		const service: E2ePartitionRequiredEntryService = app!.get(E2ePartitionRequiredEntryService);
		const range = Between(new Date(String(DAY_TWO[0])), new Date(String(DAY_TWO[1])));
		const named: ReadonlyArray<string> = [String(FIXTURE.find((entry: IFixtureEntry): boolean => isDayTwo(entry) && entry.state === "posted")?.id)];
		const where = (): Array<FindOptionsWhere<E2ePartitionRequiredEntryEntity>> => [
			{ transaction: { state: "pending" }, transactionCreatedAt: range },
			{ id: In([...named]), transactionCreatedAt: range },
		];

		statements.length = 0;
		const bound: Array<E2ePartitionRequiredEntryEntity> = (await service.getList({ take: 100, where: where() })).items;
		const boundPartitions: Array<string> = await explainTransactions([...statements]);

		statements.length = 0;
		const unbound: Array<E2ePartitionRequiredEntryEntity> = await service.repository.find({ where: where() });
		const unboundPartitions: Array<string> = await explainTransactions([...statements]);
		const toIds = (entries: Array<E2ePartitionRequiredEntryEntity>): Array<string> => entries.map(({ id }: E2ePartitionRequiredEntryEntity): string => id).toSorted();

		expect(toIds(bound)).toEqual(expected((entry: IFixtureEntry): boolean => isDayTwo(entry) && (entry.state === "pending" || named.includes(entry.id))));
		expect(toIds(bound)).toEqual(toIds(unbound));
		expect(boundPartitions).toEqual(["e2e_partition_transactions_d2"]);
		expect(unboundPartitions).toEqual(["e2e_partition_transactions_d1", "e2e_partition_transactions_d2", "e2e_partition_transactions_d3"]);
	});

	it("keeps every partition when nothing bounds the join column", async () => {
		const unbounded = await list("partition-entries", "transaction.state[operator]=eq&transaction.state[value]=posted");

		expect(unbounded.ids).toEqual(expected((entry: IFixtureEntry): boolean => entry.state === "posted"));
		expect(unbounded.partitions).toEqual(["e2e_partition_transactions_d1", "e2e_partition_transactions_d2", "e2e_partition_transactions_d3"]);
	});
});
