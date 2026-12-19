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

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";
import { createReferenceMsController, createReferenceMsEntryEntity, createReferenceMsService, E2eReferenceMsAccountEntity } from "./relation-reference-same-millisecond";

type TEntryItem = { account: { id: string } | null; createdAt: string; id: string; name: string };
type TStoredRow = { accountId: string; createdAt: string; id: string; name: string };
type TStarted = { options: Record<string, unknown>; stop: () => Promise<void> };
type TDriverCase = { label: string; start: () => Promise<TStarted>; type: "datetime" | "timestamptz" };

// Two rows of one id in one millisecond with different owners, as now() fills a ledger, and a row of another id.
const STORED_ROWS: ReadonlyArray<TStoredRow> = [
	{ accountId: "A1", createdAt: "2026-01-01T12:00:07.200100Z", id: "X", name: "P1" },
	{ accountId: "A2", createdAt: "2026-01-01T12:00:07.200900Z", id: "X", name: "P2" },
	{ accountId: "A1", createdAt: "2026-01-01T12:00:08.000000Z", id: "Y", name: "Q" },
];
const EXPECTED_ITEMS: ReadonlyArray<TEntryItem> = [
	{ account: { id: "A1" }, createdAt: "2026-01-01T12:00:07.200Z", id: "X", name: "P1" },
	{ account: { id: "A2" }, createdAt: "2026-01-01T12:00:07.200Z", id: "X", name: "P2" },
	{ account: { id: "A1" }, createdAt: "2026-01-01T12:00:08.000Z", id: "Y", name: "Q" },
];

const DRIVERS: ReadonlyArray<TDriverCase> = [
	{
		label: "SQLite",
		start: (): Promise<TStarted> => Promise.resolve({ options: { database: ":memory:", type: "better-sqlite3" }, stop: (): Promise<void> => Promise.resolve() }),
		type: "datetime",
	},
	{
		label: "PostgreSQL",
		start: async (): Promise<TStarted> => {
			const container: StartedPostgreSqlContainer = await new PostgreSqlContainer("postgres:17-alpine").start();

			return {
				options: { type: "postgres", url: container.getConnectionUri() },
				stop: async (): Promise<void> => {
					await container.stop();
				},
			};
		},
		type: "timestamptz",
	},
];

describe.each(DRIVERS)("a list that publishes the owner of each row of one id in one millisecond on $label (E2E)", ({ start, type }: TDriverCase) => {
	let app: INestApplication | undefined;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
	let stop: () => Promise<void> = (): Promise<void> => Promise.resolve();

	beforeAll(async () => {
		const started: TStarted = await start();
		const entity: new () => object = createReferenceMsEntryEntity(type);
		const service = createReferenceMsService(entity);

		stop = started.stop;

		const moduleReference = await Test.createTestingModule({
			controllers: [createReferenceMsController(entity, service, "reference-entries", { account: true }), createReferenceMsController(entity, service, "joined-entries", { account: {} })],
			imports: [TypeOrmModule.forRoot({ dropSchema: true, entities: [E2eReferenceMsAccountEntity, entity], synchronize: true, ...started.options } as never), TypeOrmModule.forFeature([entity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [service],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();

		const dataSource: DataSource = app.get<DataSource>(getDataSourceToken());
		const parameter = (index: number): string => (type === "datetime" ? "?" : `$${String(index)}`);

		await dataSource.query(`INSERT INTO e2e_reference_ms_accounts (id) VALUES ('A1'), ('A2')`);

		for (const { accountId, createdAt, id, name } of STORED_ROWS) {
			// SQLite keeps the text as given, so it stores the UTC wall clock with six digits, as another writer would.
			const stored: string = type === "datetime" ? createdAt.replace("T", " ").replace("Z", "") : createdAt;

			await dataSource.query(`INSERT INTO e2e_reference_ms_entries (id, "createdAt", "accountId", name) VALUES (${parameter(1)}, ${parameter(2)}, ${parameter(3)}, ${parameter(4)})`, [id, stored, accountId, name]);
		}
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await stop();
	});

	it.each([
		["a reference read from the join columns", "/reference-entries"],
		["a reference read through the join", "/joined-entries"],
	])("answers every row with its own owner through %s", async (_label, path) => {
		const response = await fastify.inject({ method: "GET", url: `${path}?limit=10&page=1` });

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);
		expect(response.json()).toMatchObject({ items: EXPECTED_ITEMS, totalCount: 3 });
	});
});
