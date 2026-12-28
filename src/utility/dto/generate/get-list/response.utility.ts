import type { TApiPropertyObjectDeclaredClass, TApiPropertyObjectWithDiscriminatorProperties } from "@type/decorator/api/property";

import { LIST_DTO_CONSTANT } from "@constant/dto";
import { ApiPropertyBoolean } from "@decorator/api/property/boolean.decorator";
import { ApiPropertyNumber } from "@decorator/api/property/number.decorator";
import { ApiPropertyObject } from "@decorator/api/property/object.decorator";
import { EApiPropertyNumberType } from "@enum/decorator/api";
import { Type } from "@nestjs/common";
import { PickType } from "@nestjs/swagger";
import { TDtoGenerateGetListResponseResourceClass } from "@type/utility";
import { DtoSetGeneratedName } from "@utility/dto/set-generated-name.utility";

const EXAMPLE_NUMBER: number = 1;

/**
 * Generates a DTO for paginated list responses with appropriate metadata.
 * Creates a class with count, currentPage, isTotalCountExact, items, totalCount, and totalPages properties,
 * all properly decorated with Swagger and validation decorators.
 * The bounds are those of a generated route: its query takes `limit` and `page` up to 100, and its count stops at 10,000 rows, which a `limit` of 1 turns into as many pages.
 * @param {TDtoGenerateGetListResponseResourceClass} resourceClass - The class representing the entity being listed
 * @param {Pick<TApiPropertyObjectWithDiscriminatorProperties, "discriminator" | "type"> | TDtoGenerateGetListResponseResourceClass} responseResourceClass - The response DTO class for individual items, or every item variant with the discriminator selecting it
 * @param {string} name - The name for the generated DTO class
 * @param {string} [origin] - Where the wrapper comes from, used by the OpenAPI component name check; defaults to the list response of the entity
 * @returns {Type<unknown>} A generated DTO class for paginated list responses
 */
export function DtoGenerateGetListResponse(resourceClass: TDtoGenerateGetListResponseResourceClass, responseResourceClass: Pick<TApiPropertyObjectWithDiscriminatorProperties, "discriminator" | "type"> | TDtoGenerateGetListResponseResourceClass, name: string, origin?: string): Type<unknown> {
	const itemsProperties: { type: TApiPropertyObjectDeclaredClass } | Pick<TApiPropertyObjectWithDiscriminatorProperties, "discriminator" | "type"> = typeof responseResourceClass === "function" ? { type: responseResourceClass } : { discriminator: responseResourceClass.discriminator, type: responseResourceClass.type };

	class ApiListGetResponse extends PickType(resourceClass, [] as const) {
		@ApiPropertyNumber({
			description: "Total number of items on page",
			entity: resourceClass,
			exampleValue: EXAMPLE_NUMBER,
			format: EApiPropertyNumberType.INTEGER,
			isResponse: true,
			maximum: LIST_DTO_CONSTANT.MAXIMUM_LIST_LENGTH,
			minimum: LIST_DTO_CONSTANT.MINIMUM_LIST_LENGTH,
			multipleOf: 1,
		})
		count!: number;

		@ApiPropertyNumber({
			description: "Current page number",
			entity: resourceClass,
			exampleValue: EXAMPLE_NUMBER,
			format: EApiPropertyNumberType.INTEGER,
			isResponse: true,
			maximum: LIST_DTO_CONSTANT.MAXIMUM_LIST_PAGES_COUNT,
			minimum: LIST_DTO_CONSTANT.MINIMUM_LIST_PAGES_COUNT,
			multipleOf: 1,
		})
		currentPage!: number;

		@ApiPropertyBoolean({
			description: "whether totalCount counts every matching item; false when more items match than are counted",
			entity: resourceClass,
			isResponse: true,
		})
		isTotalCountExact!: boolean;

		@ApiPropertyObject({
			entity: resourceClass,
			isArray: true,
			isResponse: true,
			isUniqueItems: true,
			maxItems: LIST_DTO_CONSTANT.MAXIMUM_LIST_LENGTH,
			minItems: LIST_DTO_CONSTANT.MINIMUM_LIST_LENGTH,
			...itemsProperties,
		})
		items!: Array<TDtoGenerateGetListResponseResourceClass>;

		@ApiPropertyNumber({
			description: "Total number of items, at most the count ceiling",
			entity: resourceClass,
			exampleValue: EXAMPLE_NUMBER,
			format: EApiPropertyNumberType.INTEGER,
			isResponse: true,
			maximum: LIST_DTO_CONSTANT.MAXIMUM_LIST_TOTAL_COUNT,
			minimum: LIST_DTO_CONSTANT.MINIMUM_LIST_LENGTH,
			multipleOf: 1,
		})
		totalCount!: number;

		@ApiPropertyNumber({
			description: "Total number of pages of the counted items",
			entity: resourceClass,
			exampleValue: EXAMPLE_NUMBER,
			format: EApiPropertyNumberType.INTEGER,
			isResponse: true,
			maximum: LIST_DTO_CONSTANT.MAXIMUM_LIST_TOTAL_COUNT,
			minimum: LIST_DTO_CONSTANT.MINIMUM_LIST_PAGES_COUNT,
			multipleOf: 1,
		})
		totalPages!: number;
	}

	DtoSetGeneratedName(ApiListGetResponse, name, origin ?? `the getList page response of entity ${resourceClass.name}`);

	return ApiListGetResponse;
}
