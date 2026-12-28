import type { Repository } from "typeorm";

import { ApiControllerGetListQueryCompleteOrder } from "@utility/api/controller/get-list/query/complete-order.utility";
import { createTypeOrmRepositoryStub } from "@test/unit/fixture";
import { describe, expect, it } from "vitest";

type TEntity = Record<string, unknown>;

interface IRepositoryOptions {
	keys?: ReadonlyArray<string>;
	orderBy?: unknown;
	relationKeys?: ReadonlyArray<string>;
	type?: string;
}

const COLUMNS: Readonly<Record<string, string>> = { "address.zip": "address_zip", createdAt: "created_at", id: "id", name: "name", rank: "sort_rank" };

const createRepository = ({ keys = ["id"], orderBy, relationKeys = [], type = "postgres" }: IRepositoryOptions = {}): Repository<TEntity> =>
	createTypeOrmRepositoryStub<TEntity>(
		{ options: { type } },
		{
			findColumnWithDatabaseName: (name: string): unknown => Object.entries(COLUMNS).flatMap(([propertyPath, databaseName]: [string, string]): Array<unknown> => (databaseName === name ? [{ propertyPath }] : []))[0],
			findColumnWithPropertyPathStrict: (propertyPath: string): unknown => (propertyPath in COLUMNS ? { propertyPath } : undefined),
			findRelationWithPropertyPath: (propertyPath: string): unknown => (relationKeys.includes(propertyPath) ? {} : undefined),
			orderBy,
			primaryColumns: keys.map((propertyPath: string): unknown => ({ propertyPath })),
		},
	);

const complete = (repository: Repository<TEntity>, order?: unknown, isJoined: boolean = false, others: object = {}): Array<[string, unknown]> => Object.entries(ApiControllerGetListQueryCompleteOrder<TEntity>(repository, { ...others, ...(order ? { order } : {}) } as never, isJoined).order ?? {});

describe("ApiControllerGetListQueryCompleteOrder", () => {
	it.each<[string, unknown, string]>([
		["a direction", { createdAt: "desc", rank: "asc" }, "asc"],
		["a descending direction", { rank: "asc", createdAt: "desc" }, "desc"],
		["a direction with nulls", { createdAt: { direction: "DESC", nulls: "LAST" } }, "desc"],
		["a number", { createdAt: -1 }, "desc"],
		["a nested column", { owner: { name: "DESC" } }, "desc"],
	])("ends an order with the key in the direction of its last entry: %s", (_label: string, order: unknown, direction: string) => {
		expect(complete(createRepository(), order)).toEqual([...Object.entries(order as object), ["id", direction]]);
	});

	it("keeps the key an order names, as one path or nested, and adds only the missing part of a composite one", () => {
		expect(complete(createRepository(), { id: "desc", name: "asc" })).toEqual([
			["id", "desc"],
			["name", "asc"],
		]);
		expect(complete(createRepository({ keys: ["address.zip"] }), { address: { zip: "desc" } })).toEqual([["address", { zip: "desc" }]]);
		expect(complete(createRepository({ keys: ["createdAt", "id"] }), { createdAt: "desc", name: undefined })).toEqual([
			["createdAt", "desc"],
			["id", "desc"],
		]);
	});

	it("sorts a list without an order by the key, after the orderBy of its entity", () => {
		expect(complete(createRepository())).toEqual([["id", "asc"]]);
		expect(complete(createRepository(), { name: undefined })).toEqual([["id", "asc"]]);
		expect(complete(createRepository({ orderBy: { name: "ASC", sort_rank: { nulls: "NULLS LAST", order: "DESC" } } }))).toEqual([
			["name", "ASC"],
			["rank", { direction: "DESC", nulls: "LAST" }],
			["id", "desc"],
		]);
	});

	it("leaves the options alone when the orderBy of the entity names no column", () => {
		expect(complete(createRepository({ orderBy: { owner: "DESC" } }))).toEqual([]);
	});

	it("leaves a joined list on SQL Server alone, where TypeORM adds the key itself", () => {
		expect(complete(createRepository({ type: "mssql" }), { name: "asc" }, true)).toEqual([["name", "asc"]]);
		expect(complete(createRepository({ type: "mssql" }), { name: "asc" })).toEqual([
			["name", "asc"],
			["id", "asc"],
		]);
	});

	it("leaves out a key that is a relation too while relations load by a query of their own", () => {
		const repository: Repository<TEntity> = createRepository({ keys: ["owner"], relationKeys: ["owner"] });

		expect(complete(repository, { name: "asc" }, true, { relationLoadStrategy: "query" })).toEqual([["name", "asc"]]);
		expect(complete(repository, { name: "asc" }, true)).toEqual([
			["name", "asc"],
			["owner", "asc"],
		]);
	});

	it("copies the options, inherited ones included, and leaves the given ones and a foreign repository alone", () => {
		const order: Record<string, string> = { name: "asc" };
		const properties: object = Object.freeze(Object.assign(Object.create({ cache: false }) as object, { order, take: 2 }));
		const completed = ApiControllerGetListQueryCompleteOrder<TEntity>(createRepository(), properties as never, false);

		expect(completed.take).toBe(2);
		expect(completed.cache).toBe(false);
		expect(order).toEqual({ name: "asc" });
		expect(ApiControllerGetListQueryCompleteOrder<TEntity>({} as never, properties as never, false)).toBe(properties);
	});
});
