import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSourceOptions, FindOptionsWhere, Logger } from "typeorm";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { And, DataSource, Equal, In } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";
import { E2eKeyReadItemController, E2eKeyReadItemEntity, E2eKeyReadItemService, E2eKeyReadNoteEntity, E2eKeyReadOwnerEntity } from "./get-by-key-statement";

const statements: Array<string> = [];

const logger: Logger = {
	log: (): void => undefined,
	logMigration: (): void => undefined,
	logQuery: (query: string): void => {
		if (query.startsWith("SELECT")) {
			statements.push(query);
		}
	},
	logQueryError: (): void => undefined,
	logQuerySlow: (): void => undefined,
	logSchemaBuild: (): void => undefined,
};

describe.each(["better-sqlite3", "postgres"] as const)("a joined read by a whole key on %s (E2E)", (type) => {
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer | undefined;
	let service: E2eKeyReadItemService;

	const read = async (where: Array<FindOptionsWhere<E2eKeyReadItemEntity>> | FindOptionsWhere<E2eKeyReadItemEntity>): Promise<E2eKeyReadItemEntity> => await service.get({ where });

	beforeAll(async () => {
		container = type === "postgres" ? await new PostgreSqlContainer("postgres:17-alpine").start() : undefined;

		const connection = container ? { type, url: container.getConnectionUri() } : { database: ":memory:", type };
		const moduleReference = await Test.createTestingModule({
			controllers: [E2eKeyReadItemController],
			imports: [TypeOrmModule.forRoot({ ...connection, entities: [E2eKeyReadItemEntity, E2eKeyReadNoteEntity, E2eKeyReadOwnerEntity], logger, synchronize: true } as DataSourceOptions), TypeOrmModule.forFeature([E2eKeyReadItemEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [E2eKeyReadItemService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		service = app.get(E2eKeyReadItemService);

		const dataSource: DataSource = app.get<DataSource>(getDataSourceToken());

		await dataSource.getRepository(E2eKeyReadOwnerEntity).insert([
			{ id: "owner-1", name: "first" },
			{ id: "owner-2", name: "second" },
		]);
		await dataSource.getRepository(E2eKeyReadItemEntity).insert([
			{ code: "a", id: "item-1", owner: { id: "owner-1" }, region: "eu", slot: "free" },
			{ code: "a", id: "item-2", owner: { id: "owner-2" }, region: "us", slot: "free" },
		]);
		await dataSource.getRepository(E2eKeyReadNoteEntity).insert([
			{ id: "note-1", item: { id: "item-1" } },
			{ id: "note-2", item: { id: "item-1" } },
		]);
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	beforeEach(() => {
		statements.length = 0;
	});

	it("answers a generated GET with an eager relation in one statement, and a missing row with 404", async () => {
		const fastify = app!.getHttpAdapter().getInstance() as { inject: (options: { method: string; url: string }) => Promise<{ json: () => { id: string }; statusCode: number }> };
		const found = await fastify.inject({ method: "GET", url: "/key-read-items/item-1" });

		expect(found.statusCode, JSON.stringify(found.json())).toBe(HttpStatus.OK);
		expect(found.json().id).toBe("item-1");
		expect(statements).toHaveLength(1);
		expect(statements[0]).toContain("JOIN");

		expect((await fastify.inject({ method: "GET", url: "/key-read-items/item-9" })).statusCode).toBe(HttpStatus.NOT_FOUND);
	});

	it("loads every row of a to-many relation in the one statement", async () => {
		const item: E2eKeyReadItemEntity = await read({ id: "item-1" });

		expect(item.notes.map(({ id }: E2eKeyReadNoteEntity): string => id).toSorted()).toEqual(["note-1", "note-2"]);
		expect(item.owner.name).toBe("first");
		expect(statements).toHaveLength(1);
	});

	it.each<[string, Array<FindOptionsWhere<E2eKeyReadItemEntity>> | FindOptionsWhere<E2eKeyReadItemEntity>]>([
		["a composite unique constraint", { code: "a", region: "us" }],
		["the key next to a scope over the relation", { id: And(Equal("item-2"), In(["item-1", "item-2"])), owner: { name: "second" } }],
		[
			"one key in every branch of an OR",
			[
				{ id: "item-2", region: "eu" },
				{ id: "item-2", owner: { name: "second" } },
			],
		],
	])("reads by %s in one statement", async (_label, where) => {
		expect((await read(where)).id).toBe("item-2");
		expect(statements).toHaveLength(1);
	});

	it.each<[string, Array<FindOptionsWhere<E2eKeyReadItemEntity>> | FindOptionsWhere<E2eKeyReadItemEntity>]>([
		["a part of a unique key", { code: "a" }],
		["a partial unique index", { slot: "free" }],
		["two keys", [{ id: "item-1" }, { id: "item-2" }]],
	])("keeps the row limit for %s, which may match several rows", async (_label, where) => {
		expect(["item-1", "item-2"]).toContain((await read(where)).id);
		expect(statements).toHaveLength(2);
		expect(statements[0]).toMatch(/LIMIT 1$/u);
	});
});
