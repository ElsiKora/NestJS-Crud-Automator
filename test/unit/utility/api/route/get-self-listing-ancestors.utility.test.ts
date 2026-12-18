import "reflect-metadata";

import { ApiExtraModels, ApiProperty } from "@nestjs/swagger";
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

class SelfListingOtherGroupDto {}

class SelfListingOtherSubGroupDto extends SelfListingOtherGroupDto {}

// Reaches the subclass through a plain Swagger property two levels down, through a lazy array type, and through an extra model.
class SelfListingInnerHolderDto {
	@ApiProperty({ type: SelfListingSubGroupDto })
	public group!: SelfListingSubGroupDto;
}

class SelfListingHolderDto {
	@ApiProperty({ type: () => [SelfListingDeepSubGroupDto] })
	public groups!: Array<SelfListingDeepSubGroupDto>;

	@ApiProperty({ type: SelfListingInnerHolderDto })
	public inner!: SelfListingInnerHolderDto;
}

@ApiExtraModels(SelfListingOtherSubGroupDto)
class SelfListingExtraModelHolderDto {
	@ApiProperty({ type: String })
	public name!: string;
}

// Holds a lazy type that cannot resolve yet, as in a circular import still loading.
class SelfListingUnresolvedHolderDto {
	@ApiProperty({
		type: (): never => {
			throw new ReferenceError("Cannot access 'Later' before initialization");
		},
	})
	public later!: unknown;

	@ApiProperty({ type: SelfListingSubGroupDto })
	public group!: SelfListingSubGroupDto;
}

// Two classes that reach each other through lazy property types, a class holding its own type, and a diamond whose two sides reach one subclass.
class SelfListingCycleADto {
	@ApiProperty({ type: () => SelfListingCycleBDto })
	public b!: unknown;
}

class SelfListingCycleBDto {
	@ApiProperty({ type: () => SelfListingCycleADto })
	public a!: SelfListingCycleADto;

	@ApiProperty({ type: SelfListingSubGroupDto })
	public group!: SelfListingSubGroupDto;
}

class SelfListingSelfDto {
	@ApiProperty({ type: () => SelfListingSelfDto })
	public self!: SelfListingSelfDto;

	@ApiProperty({ type: SelfListingDeepSubGroupDto })
	public group!: SelfListingDeepSubGroupDto;
}

class SelfListingDiamondLeftDto {
	@ApiProperty({ type: SelfListingSubGroupDto })
	public group!: SelfListingSubGroupDto;
}

class SelfListingDiamondRightDto {
	@ApiProperty({ type: [SelfListingSubGroupDto] })
	public groups!: Array<SelfListingSubGroupDto>;

	@ApiProperty({ type: SelfListingOtherSubGroupDto })
	public other!: SelfListingOtherSubGroupDto;
}

class SelfListingDiamondDto {
	@ApiProperty({ type: SelfListingDiamondLeftDto })
	public left!: SelfListingDiamondLeftDto;

	@ApiProperty({ type: SelfListingDiamondRightDto })
	public right!: SelfListingDiamondRightDto;
}

// Swagger calls a function named `type` even though it has a prototype, as `type: function type() { ... }` gives.
class SelfListingNamedTypeHolderDto {
	@ApiProperty({
		type: function type(): typeof SelfListingSubGroupDto {
			return SelfListingSubGroupDto;
		},
	})
	public group!: SelfListingSubGroupDto;
}

RegisterAutoDtoChild(SelfListingGroupDto.prototype, [SelfListingLeafDto, SelfListingGroupDto]);
RegisterAutoDtoChild(SelfListingOtherGroupDto.prototype, SelfListingOtherGroupDto);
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

	it("finds the self-listing parents of the classes a route type reaches through property types, lazy and array types, and extra models", () => {
		expect(ApiRouteGetSelfListingAncestors(SelfListingInnerHolderDto)).toEqual([SelfListingGroupDto]);
		expect(ApiRouteGetSelfListingAncestors(SelfListingHolderDto)).toEqual([SelfListingGroupDto]);
		expect(ApiRouteGetSelfListingAncestors(SelfListingExtraModelHolderDto)).toEqual([SelfListingOtherGroupDto]);
	});

	it("walks a cycle, a class that holds its own type, and a diamond once each", () => {
		expect(ApiRouteGetSelfListingAncestors(SelfListingCycleADto)).toEqual([SelfListingGroupDto]);
		expect(ApiRouteGetSelfListingAncestors(SelfListingCycleBDto)).toEqual([SelfListingGroupDto]);
		expect(ApiRouteGetSelfListingAncestors(SelfListingSelfDto)).toEqual([SelfListingGroupDto]);
		expect(ApiRouteGetSelfListingAncestors(SelfListingDiamondDto)).toEqual([SelfListingGroupDto, SelfListingOtherGroupDto]);
	});

	it("follows a function named type as a lazy type, as Swagger does", () => {
		expect(ApiRouteGetSelfListingAncestors(SelfListingNamedTypeHolderDto)).toEqual([SelfListingGroupDto]);
	});

	it("skips a lazy type that cannot resolve yet and still walks the other properties", () => {
		expect(ApiRouteGetSelfListingAncestors(SelfListingUnresolvedHolderDto)).toEqual([SelfListingGroupDto]);
	});

	it("adds the self-listing parent when a route collects the DTOs of a subclass", () => {
		const collected: Array<unknown> = [];

		ApiRouteCollectDtoWithRegisteredChildren(collected as never, SelfListingSubGroupDto);

		expect(collected).toEqual([SelfListingSubGroupDto, SelfListingGroupDto]);
	});

	it("adds the self-listing parent when a route collects a DTO that nests a subclass", () => {
		const collected: Array<unknown> = [];

		ApiRouteCollectDtoWithRegisteredChildren(collected as never, SelfListingHolderDto);

		expect(collected).toEqual([SelfListingHolderDto, SelfListingGroupDto]);
	});
});
