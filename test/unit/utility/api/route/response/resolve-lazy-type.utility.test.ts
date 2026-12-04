import { ApiRouteResolveLazyResponseType } from "@utility/api/route/response";
import { describe, expect, it } from "vitest";

class LazyResolvedDto {}

describe("ApiRouteResolveLazyResponseType", () => {
	it("resolves a lazy type named type, as an object property gives it", () => {
		const options: { type: () => typeof LazyResolvedDto } = { type: (): typeof LazyResolvedDto => LazyResolvedDto };

		expect(ApiRouteResolveLazyResponseType(options.type)).toBe(LazyResolvedDto);
	});

	it("resolves an anonymous arrow function, as the array shorthand gives it", () => {
		const shorthand: Array<() => typeof LazyResolvedDto> = [(): typeof LazyResolvedDto => LazyResolvedDto];

		expect(ApiRouteResolveLazyResponseType(shorthand[0])).toBe(LazyResolvedDto);
	});

	it.each<unknown>([LazyResolvedDto, String, Date, BigInt, "string", undefined])("returns %s as it is", (type: unknown) => {
		expect(ApiRouteResolveLazyResponseType(type)).toBe(type);
	});
});
