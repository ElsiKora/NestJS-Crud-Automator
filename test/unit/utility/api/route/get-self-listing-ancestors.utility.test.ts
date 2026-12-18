import "reflect-metadata";

import { ApiRouteCollectDtoWithRegisteredChildren } from "@utility/api/route/dto-collect-with-registered-children.utility";
import { ApiRouteGetSelfListingAncestors } from "@utility/api/route/get-self-listing-ancestors.utility";
import { RegisterAutoDtoChild } from "@utility/register-auto-dto-child.utility";
import { describe, expect, it } from "vitest";

class SelfListingLeafDto {}

class SelfListingGroupDto {}

class SelfListingSubGroupDto extends SelfListingGroupDto {}

class SelfListingDeepSubGroupDto extends SelfListingSubGroupDto {}

class SelfListingPlainDto {}

class SelfListingPlainSubDto extends SelfListingPlainDto {}

RegisterAutoDtoChild(SelfListingGroupDto.prototype, [SelfListingLeafDto, SelfListingGroupDto]);
RegisterAutoDtoChild(SelfListingPlainDto.prototype, SelfListingLeafDto);

describe("ApiRouteGetSelfListingAncestors", () => {
	it("finds the parent classes that list their own class, at any depth", () => {
		expect(ApiRouteGetSelfListingAncestors(SelfListingSubGroupDto)).toEqual([SelfListingGroupDto]);
		expect(ApiRouteGetSelfListingAncestors(SelfListingDeepSubGroupDto)).toEqual([SelfListingGroupDto]);
	});

	it("finds none for the self-listing class itself, a class whose parents list only other classes, or a value that is not a class", () => {
		expect(ApiRouteGetSelfListingAncestors(SelfListingGroupDto)).toEqual([]);
		expect(ApiRouteGetSelfListingAncestors(SelfListingPlainSubDto)).toEqual([]);
		expect(ApiRouteGetSelfListingAncestors(String)).toEqual([]);
		expect(ApiRouteGetSelfListingAncestors(undefined)).toEqual([]);
	});

	it("adds the self-listing parent when a route collects the DTOs of a subclass", () => {
		const collected: Array<unknown> = [];

		ApiRouteCollectDtoWithRegisteredChildren(collected as never, SelfListingSubGroupDto);

		expect(collected).toEqual([SelfListingSubGroupDto, SelfListingGroupDto]);
	});
});
