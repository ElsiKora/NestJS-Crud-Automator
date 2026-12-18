import { ApiRouteResponseNullRelationReferences } from "@utility/api/route/response/null-relation-reference.utility";
import { describe, expect, it } from "vitest";

describe("ApiRouteResponseNullRelationReferences", () => {
	it("sets a reference whose join column map holds a null to null, on one entity and on an array", () => {
		const entity = { other: { id: null }, pair: { code: "a", region: null }, target: { id: null } };
		const rows = [{ target: { id: "t1" } }, { target: { id: null } }];

		expect(ApiRouteResponseNullRelationReferences(entity, ["pair", "target"])).toEqual({ other: { id: null }, pair: null, target: null });
		expect(ApiRouteResponseNullRelationReferences(rows, ["target"])).toEqual([{ target: { id: "t1" } }, { target: null }]);
	});

	it("leaves values that are not entities, and reads without join column references, unchanged", () => {
		const entity = { target: { id: null } };

		expect(ApiRouteResponseNullRelationReferences(entity, [])).toEqual({ target: { id: null } });
		expect(ApiRouteResponseNullRelationReferences(undefined, ["target"])).toBeUndefined();
		expect(ApiRouteResponseNullRelationReferences(null, ["target"])).toBeNull();
		expect(ApiRouteResponseNullRelationReferences([null, 1, { target: null }], ["target"])).toEqual([null, 1, { target: null }]);
	});
});
