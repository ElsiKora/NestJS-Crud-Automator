import type { EntityMetadata } from "typeorm";

import { ApiControllerGetListQueryCompleteOrder } from "@utility/api/controller/get-list/query/complete-order.utility";
import { describe, expect, it } from "vitest";

const metadata = (primaryPaths: ReadonlyArray<string>, orderBy?: unknown): EntityMetadata => ({ orderBy, primaryColumns: primaryPaths.map((propertyPath: string): unknown => ({ propertyPath })) }) as unknown as EntityMetadata;
const complete = (entity: EntityMetadata, order?: unknown): Array<[string, unknown]> => Object.entries(ApiControllerGetListQueryCompleteOrder<Record<string, unknown>>(entity, order as never) ?? {});

describe("ApiControllerGetListQueryCompleteOrder", () => {
	it("ends an order with the key in the direction of its last entry", () => {
		expect(complete(metadata(["id"]), { rank: "asc", createdAt: "desc" })).toEqual([
			["rank", "asc"],
			["createdAt", "desc"],
			["id", "desc"],
		]);
		expect(complete(metadata(["id"]), { createdAt: { direction: "DESC", nulls: "LAST" } })).toEqual([
			["createdAt", { direction: "DESC", nulls: "LAST" }],
			["id", "desc"],
		]);
	});

	it("keeps a key the order names and adds only the missing part of a composite one", () => {
		expect(complete(metadata(["id"]), { id: "desc", name: "asc" })).toEqual([
			["id", "desc"],
			["name", "asc"],
		]);
		expect(complete(metadata(["createdAt", "id"]), { createdAt: "desc" })).toEqual([
			["createdAt", "desc"],
			["id", "desc"],
		]);
	});

	it("sorts a list without an order by the key, after the orderBy of its entity", () => {
		expect(complete(metadata(["id"]))).toEqual([["id", "asc"]]);
		expect(complete(metadata(["id"]), {})).toEqual([["id", "asc"]]);
		expect(complete(metadata(["id"], { name: "ASC", rank: { nulls: "NULLS LAST", order: "DESC" } }))).toEqual([
			["name", "ASC"],
			["rank", { direction: "DESC", nulls: "LAST" }],
			["id", "desc"],
		]);
	});

	it("does not change the order it is given and leaves an entity without a key alone", () => {
		const order: Record<string, string> = { name: "asc" };

		expect(complete(metadata([]), order)).toEqual([["name", "asc"]]);
		expect(ApiControllerGetListQueryCompleteOrder(metadata([]), undefined)).toBeUndefined();
		complete(metadata(["id"]), order);
		expect(order).toEqual({ name: "asc" });
	});
});
