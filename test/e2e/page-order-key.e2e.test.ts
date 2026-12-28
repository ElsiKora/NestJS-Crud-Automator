import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSourceOptions } from "typeorm";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";
import { E2ePageOrderGroupEntity, E2ePageOrderItemController, E2ePageOrderItemEntity, E2ePageOrderItemService, E2ePageOrderRelatedController, E2ePageOrderRelatedEntity, E2ePageOrderRelatedService, E2ePageOrderSortedController, E2ePageOrderSortedEntity, E2ePageOrderSortedService, E2ePageOrderSubscriber } from "./page-order-key";

// Stored in this order, so neither the insertion order nor the reverse of it is the key order.
const IDS: ReadonlyArray<string> = ["d", "a", "f", "c", "b", "e"];

describe.each(["better-sqlite3", "postgres"] as const)("the order of a generated PAGE list on %s (E2E)", (type) => {
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer | undefined;

	const walk = async (path: string, order: string = ""): Promise<Array<string>> => {
		const fastify = app!.getHttpAdapter().getInstance() as { inject: (options: { method: string; url: string }) => Promise<{ json: () => { items: Array<{ id: string }> }; statusCode: number }> };
		const ids: Array<string> = [];

		for (const page of [1, 2, 3]) {
			const response = await fastify.inject({ method: "GET", url: `/${path}?limit=2&page=${String(page)}${order}` });

			expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);
			ids.push(...response.json().items.map(({ id }: { id: string }): string => id));
		}

		return ids;
	};

	beforeAll(async () => {
		container = type === "postgres" ? await new PostgreSqlContainer("postgres:17-alpine").start() : undefined;

		const connection = container ? { type, url: container.getConnectionUri() } : { database: ":memory:", type };
		const moduleReference = await Test.createTestingModule({
			controllers: [E2ePageOrderItemController, E2ePageOrderRelatedController, E2ePageOrderSortedController],
			imports: [TypeOrmModule.forRoot({ ...connection, entities: [E2ePageOrderGroupEntity, E2ePageOrderItemEntity, E2ePageOrderRelatedEntity, E2ePageOrderSortedEntity], synchronize: true } as DataSourceOptions), TypeOrmModule.forFeature([E2ePageOrderItemEntity, E2ePageOrderRelatedEntity, E2ePageOrderSortedEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [E2ePageOrderItemService, E2ePageOrderRelatedService, E2ePageOrderSortedService, E2ePageOrderSubscriber],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();

		const dataSource: DataSource = app.get<DataSource>(getDataSourceToken());

		await dataSource.getRepository(E2ePageOrderGroupEntity).insert([{ id: "group" }, { id: "last" }]);

		for (const id of IDS) {
			await dataSource.getRepository(E2ePageOrderItemEntity).insert({ group: { id: "group" }, id, rank: 1 });
			await dataSource.getRepository(E2ePageOrderRelatedEntity).insert({ group: { id: id === "a" ? "last" : "group" }, id });
			await dataSource.getRepository(E2ePageOrderSortedEntity).insert({ id, rank: id < "c" ? 2 : 1 });
		}
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	it("sorts rows with one order value by the key, in the direction of the order", async () => {
		expect(await walk("page-order-items", "&orderBy=rank&orderDirection=asc")).toEqual(["a", "b", "c", "d", "e", "f"]);
		expect(await walk("page-order-items", "&orderBy=rank&orderDirection=desc")).toEqual(["f", "e", "d", "c", "b", "a"]);
	});

	it("sorts a list without an order by the key", async () => {
		expect(await walk("page-order-items")).toEqual(["a", "b", "c", "d", "e", "f"]);
	});

	it("shows a subscriber that the request names no order, and ends the order it sets with the key", async () => {
		E2ePageOrderSubscriber.isActive = true;

		try {
			expect(await walk("page-order-items")).toEqual(["f", "e", "d", "c", "b", "a"]);
		} finally {
			E2ePageOrderSubscriber.isActive = false;
		}
	});

	it("keeps the orderBy of an entity that names a relation", async () => {
		const ids: Array<string> = await walk("page-order-related");

		expect(ids[0]).toBe("a");
		expect(ids.toSorted()).toEqual(["a", "b", "c", "d", "e", "f"]);
	});

	it("keeps the orderBy of the entity, given by its database column, before the key", async () => {
		expect(await walk("page-order-sorted")).toEqual(["b", "a", "f", "e", "d", "c"]);
	});
});
