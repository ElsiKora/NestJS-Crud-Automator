import { ApiRouteResponseCompleteTotalExactness } from "@utility/api/route/response/complete-total-exactness.utility";
import { describe, expect, it } from "vitest";

class CompleteTotalEnvelope {
	public items: Array<unknown> = [];

	public totalCount: number = 10_000;
}

describe("ApiRouteResponseCompleteTotalExactness", () => {
	it.each([[{ items: [], totalCount: 1 }], [{ isTotalCountExact: undefined, items: [], totalCount: 1 }], [{ isTotalCountExact: "yes", items: [], totalCount: 1 }]])("adds the value of the read to %o", (response) => {
		expect(ApiRouteResponseCompleteTotalExactness(response, false)).toEqual({ isTotalCountExact: false, items: [], totalCount: 1 });
	});

	it("copies a frozen envelope with its class and leaves the original alone", () => {
		const envelope: CompleteTotalEnvelope = Object.freeze(new CompleteTotalEnvelope());
		const completed: unknown = ApiRouteResponseCompleteTotalExactness(envelope, false);

		expect(completed).toBeInstanceOf(CompleteTotalEnvelope);
		expect(completed).toMatchObject({ isTotalCountExact: false, totalCount: 10_000 });
		expect(envelope).not.toHaveProperty("isTotalCountExact");
	});

	it.each([[{ isTotalCountExact: true, items: [] }], [{ data: [] }], [[]], [null], [undefined], ["text"]])("returns %o itself", (response) => {
		expect(ApiRouteResponseCompleteTotalExactness(response, false)).toBe(response);
	});
});
