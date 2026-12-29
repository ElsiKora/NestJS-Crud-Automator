import "reflect-metadata";

import type { Type } from "@nestjs/common";

import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { ApiPropertyObject } from "@decorator/api/property/object.decorator";
import { ApiPropertyString } from "@decorator/api/property/string.decorator";
import { EApiDtoType, EApiPropertyStringType, EApiRouteType } from "@enum/decorator/api";
import { DtoGenerateContextualManualDto } from "@utility/dto/generate/manual-child.utility";
import { describe, expect, it } from "vitest";

const KIND = { description: "kind", exampleValue: "group", format: EApiPropertyStringType.STRING, maxLength: 16, minLength: 1, pattern: "/^.+$/" } as const;

class RecursionConditionDto {
	@ApiPropertyString({ ...KIND, entity: RecursionConditionDto })
	public kind!: string;
}

class RecursionGroupDto {
	@ApiPropertyString({ ...KIND, entity: RecursionGroupDto })
	public kind!: string;

	@ApiPropertyObject({
		description: "conditions",
		discriminator: { mapping: { condition: RecursionConditionDto, group: RecursionGroupDto }, propertyName: "kind" },
		entity: RecursionGroupDto,
		isArray: true,
		isUniqueItems: false,
		maxItems: 4,
		minItems: 0,
		shouldValidateNested: true,
		type: [RecursionConditionDto, RecursionGroupDto],
	})
	public conditions!: Array<RecursionConditionDto | RecursionGroupDto>;
}

describe("DtoGenerateContextualManualDto recursion", () => {
	const wrapper: Type<unknown> = DtoGenerateContextualManualDto(RecursionGroupDto, EApiRouteType.CREATE, EApiDtoType.BODY, "RecursionParentCreateBodyDTO", "condition");
	const { items: conditions }: { items: { discriminator: { mapping: Record<string, string> }; oneOf: Array<{ $ref: string }> } } = Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, wrapper.prototype as object, "conditions") as never;

	it("points a DTO that lists itself at its own wrapper instead of wrapping it again at every level", () => {
		expect(wrapper.name).toBe("RecursionParentCreateBodyConditionDTO");
		expect(conditions.oneOf).toEqual([{ $ref: "#/components/schemas/RecursionParentCreateBodyConditionConditionsConditionDTO" }, { $ref: "#/components/schemas/RecursionParentCreateBodyConditionDTO" }]);
		expect(conditions.discriminator.mapping).toEqual({ condition: "#/components/schemas/RecursionParentCreateBodyConditionConditionsConditionDTO", group: "#/components/schemas/RecursionParentCreateBodyConditionDTO" });
	});

	it("registers only the other variant as an extra model of the wrapper", () => {
		expect((Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.EXTRA_MODELS, wrapper) as Array<{ name: string }>).map(({ name }: { name: string }): string => name)).toEqual(["RecursionParentCreateBodyConditionConditionsConditionDTO"]);
	});

	it("wraps the DTO anew in another context once its wrapper is done", () => {
		const responseWrapper: Type<unknown> = DtoGenerateContextualManualDto(RecursionGroupDto, EApiRouteType.GET, EApiDtoType.RESPONSE, "RecursionParentGetResponseDTO", "condition");

		expect(responseWrapper).not.toBe(wrapper);
		expect((Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, responseWrapper.prototype as object, "conditions") as { items: { oneOf: Array<{ $ref: string }> } }).items.oneOf).toContainEqual({ $ref: "#/components/schemas/RecursionParentGetResponseConditionDTO" });
	});
});
