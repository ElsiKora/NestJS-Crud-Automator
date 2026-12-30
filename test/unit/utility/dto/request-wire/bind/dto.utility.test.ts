import "reflect-metadata";

import { ApiPropertyBoolean } from "@decorator/api/property/boolean.decorator";
import { ApiPropertyDate } from "@decorator/api/property/date.decorator";
import { ApiPropertyEnum } from "@decorator/api/property/enum.decorator";
import { ApiPropertyNumber } from "@decorator/api/property/number.decorator";
import { ApiPropertyObject } from "@decorator/api/property/object.decorator";
import { ApiPropertyString } from "@decorator/api/property/string.decorator";
import { ApiPropertyUUID } from "@decorator/api/property/uuid.decorator";
import { EApiDtoType, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType } from "@enum/decorator/api";
import { PickType } from "@nestjs/swagger";
import { DtoAutoContextPop, DtoAutoContextPush } from "@utility/dto/auto/context";
import { DtoRequestWireBindDto } from "@utility/dto/request-wire/bind";
import { plainToInstance, Transform } from "class-transformer";
import { defaultMetadataStorage } from "class-transformer/cjs/storage.js";
import { validateSync } from "class-validator";
import { describe, expect, it } from "vitest";

class RequestWireEntity {}

const COUNT_OPTIONS = { description: "count", entity: RequestWireEntity, exampleValue: 1, format: EApiPropertyNumberType.INTEGER, isRequired: false, maximum: 100, minimum: 0, multipleOf: 1 } as const;
const NAMES_OPTIONS = { description: "names", entity: RequestWireEntity, exampleValue: ["a"] as Array<string>, format: EApiPropertyStringType.STRING, isArray: true, isRequired: false, isUniqueItems: false, maxItems: 5, maxLength: 5, minItems: 1, minLength: 1, pattern: "/^.+$/" } as const;
const FLAG_OPTIONS = { description: "flag", entity: RequestWireEntity, isRequired: false } as const;

/**
 * Declares a fresh DTO class with an integer `count` and a boolean `flag`, so each test binds its own classes.
 * @returns {new () => { count?: unknown; flag?: unknown }} The class.
 */
function createScalarDto(): new () => { count?: unknown; flag?: unknown } {
	class ScalarDto {
		@ApiPropertyNumber(COUNT_OPTIONS)
		public count?: unknown;

		@ApiPropertyBoolean(FLAG_OPTIONS)
		public flag?: unknown;
	}

	return ScalarDto;
}

/**
 * Reads a plain object into a DTO and lists the failing properties.
 * @param {new () => object} dto - DTO class.
 * @param {Record<string, unknown>} plain - Request value.
 * @returns {{ errors: Array<string>; instance: Record<string, unknown> }} The instance and the failing properties.
 */
function read(dto: new () => object, plain: Record<string, unknown>): { errors: Array<string>; instance: Record<string, unknown> } {
	const instance: Record<string, unknown> = plainToInstance(dto, plain) as Record<string, unknown>;

	return { errors: validateSync(instance).map((error: { property: string }): string => error.property), instance };
}

describe("DtoRequestWireBindDto", () => {
	it("keeps text in a class no route has bound, as a JSON body reads it", () => {
		const dto: new () => object = createScalarDto();

		expect(read(dto, { count: "5", flag: "true" })).toEqual({ errors: ["count", "flag"], instance: { count: "5", flag: "true" } });
		expect(read(dto, { count: 5, flag: true })).toEqual({ errors: [], instance: { count: 5, flag: true } });
	});

	it.each([EApiDtoType.QUERY, EApiDtoType.PARAMETERS])("converts canonical text in a class bound as %s", (dtoType: EApiDtoType) => {
		const dto: new () => object = createScalarDto();

		DtoRequestWireBindDto(dto, dtoType, "a test route");

		expect(read(dto, { count: "5", flag: "false" })).toEqual({ errors: [], instance: { count: 5, flag: false } });
		expect(read(dto, { count: "05", flag: "no" }).errors).toEqual(["count", "flag"]);
	});

	it("keeps text in a class bound as BODY", () => {
		const dto: new () => object = createScalarDto();

		DtoRequestWireBindDto(dto, EApiDtoType.BODY, "a test route");

		expect(read(dto, { count: "5", flag: "true" }).errors).toEqual(["count", "flag"]);
	});

	it("converts inherited properties on the bound subclass only, so the parent stays a JSON body class", () => {
		const parent: new () => object = createScalarDto();

		class QueryDto extends parent {}

		DtoRequestWireBindDto(QueryDto, EApiDtoType.QUERY, "a test query");
		DtoRequestWireBindDto(parent, EApiDtoType.BODY, "a test body");

		expect(read(QueryDto, { count: "5" }).instance.count).toBe(5);
		expect(read(parent, { count: "5" }).errors).toEqual(["count"]);
	});

	it("converts the properties of a mapped type bound as a query", () => {
		const source: new () => object = createScalarDto();

		class PickedQueryDto extends PickType(source as new () => { count?: unknown; flag?: unknown }, ["count"] as const) {}

		DtoRequestWireBindDto(PickedQueryDto, EApiDtoType.QUERY, "a test query");

		expect(read(PickedQueryDto, { count: "5" }).instance.count).toBe(5);
		expect(read(source, { count: "5" }).errors).toEqual(["count"]);
	});

	it("follows nested DTOs: a query converts them, a body keeps their text", () => {
		const nestedQuery: new () => object = createScalarDto();
		const nestedBody: new () => object = createScalarDto();

		class QueryDto {
			@ApiPropertyObject({ description: "filter", entity: RequestWireEntity, isRequired: false, shouldValidateNested: true, type: nestedQuery })
			public filter?: object;
		}

		class BodyDto {
			@ApiPropertyObject({ description: "items", entity: RequestWireEntity, isArray: true, isRequired: false, isUniqueItems: false, maxItems: 5, minItems: 1, shouldValidateNested: true, type: nestedBody })
			public items?: Array<object>;
		}

		DtoRequestWireBindDto(QueryDto, EApiDtoType.QUERY, "a test query");
		DtoRequestWireBindDto(BodyDto, EApiDtoType.BODY, "a test body");

		expect(read(QueryDto, { filter: { count: "5" } })).toEqual({ errors: [], instance: { filter: expect.objectContaining({ count: 5 }) as unknown } });
		expect(read(BodyDto, { items: [{ count: 5 }, { count: "5" }] }).errors).toEqual(["items"]);
		expect(read(BodyDto, { items: [{ count: 5, flag: true }] }).errors).toEqual([]);
	});

	it("reads the same however often a class is bound, and writes nothing to it", () => {
		const dto: new () => object = createScalarDto();

		class QueryDto extends dto {}

		DtoRequestWireBindDto(QueryDto, EApiDtoType.QUERY, "a test query");
		DtoRequestWireBindDto(QueryDto, EApiDtoType.QUERY, "another test query");

		expect(defaultMetadataStorage._transformMetadatas.get(QueryDto)?.get("count")).toBeUndefined();
		expect(read(QueryDto, { count: "5" }).instance.count).toBe(5);
	});

	it("converts a property of a generated QUERY or PARAMETERS DTO without a binding", () => {
		class GeneratedQueryDto {
			public count?: unknown;
		}

		DtoAutoContextPush(GeneratedQueryDto.prototype, EApiRouteType.GET_LIST, EApiDtoType.QUERY);

		try {
			ApiPropertyNumber(COUNT_OPTIONS)(GeneratedQueryDto.prototype, "count");
		} finally {
			DtoAutoContextPop(GeneratedQueryDto.prototype);
		}

		expect(read(GeneratedQueryDto, { count: "5" }).instance.count).toBe(5);
	});

	it.each([
		["a body, then a query", EApiDtoType.BODY, EApiDtoType.QUERY],
		["a query, then a body", EApiDtoType.QUERY, EApiDtoType.BODY],
		["a path, then a body", EApiDtoType.PARAMETERS, EApiDtoType.BODY],
	])("refuses one class read from %s", (_order: string, first: EApiDtoType, second: EApiDtoType) => {
		const dto: new () => object = createScalarDto();

		DtoRequestWireBindDto(dto, first, first === EApiDtoType.BODY ? "the body of route a" : "the query of route a");

		expect(() => {
			DtoRequestWireBindDto(dto, second, second === EApiDtoType.BODY ? "the body of route b" : "the query of route b");
		}).toThrow(/DTO ScalarDto is read from text in the query of route [ab] and from a JSON body in the body of route [ab]\. .* declare a separate DTO for each$/);
	});

	it("lets a body class inherit from a query class, and reads JSON in it", () => {
		const parent: new () => object = createScalarDto();

		class BodyDto extends parent {}

		DtoRequestWireBindDto(parent, EApiDtoType.QUERY, "the query of route a");
		DtoRequestWireBindDto(BodyDto, EApiDtoType.BODY, "the body of route b");

		expect(read(parent, { count: "5" }).instance.count).toBe(5);
		expect(read(BodyDto, { count: "5" }).errors).toEqual(["count"]);
	});

	it("reads JSON in a mapped type made from a class that is bound to a query already", () => {
		class QueryDto {
			@ApiPropertyNumber(COUNT_OPTIONS)
			public count?: unknown;

			@ApiPropertyString(NAMES_OPTIONS)
			public names?: Array<string>;
		}

		DtoRequestWireBindDto(QueryDto, EApiDtoType.QUERY, "the query of route a");

		class PickedBodyDto extends PickType(QueryDto, ["count", "names"] as const) {}

		DtoRequestWireBindDto(PickedBodyDto, EApiDtoType.BODY, "the body of route b");

		expect(read(QueryDto, { count: "5", names: "a" })).toEqual({ errors: [], instance: { count: 5, names: ["a"] } });
		expect(read(PickedBodyDto, { count: "5", names: "a" }).errors).toEqual(["count", "names"]);
		expect(read(PickedBodyDto, { count: 5, names: ["a"] }).errors).toEqual([]);
	});

	it("runs a transform of the application in a query class before or after the text reading, as declared", () => {
		class SplitDto {
			@Transform(({ value }: { value: string }): Array<string> => value.split(","))
			@ApiPropertyString(NAMES_OPTIONS)
			public names?: Array<string>;
		}

		class UpperDto {
			@ApiPropertyString(NAMES_OPTIONS)
			@Transform(({ value }: { value: Array<string> }): Array<string> => value.map((item: string): string => item.toUpperCase()))
			public names?: Array<string>;
		}

		class InheritedUpperDto extends UpperDto {}

		for (const dto of [SplitDto, UpperDto, InheritedUpperDto]) {
			DtoRequestWireBindDto(dto, EApiDtoType.QUERY, "a test query");
		}

		expect(read(SplitDto, { names: "a,b" })).toEqual({ errors: [], instance: { names: ["a", "b"] } });
		expect(read(SplitDto, { names: "a" })).toEqual({ errors: [], instance: { names: ["a"] } });
		expect(read(UpperDto, { names: "a" })).toEqual({ errors: [], instance: { names: ["A"] } });
		expect(read(InheritedUpperDto, { names: "a" })).toEqual({ errors: [], instance: { names: ["A"] } });
	});

	it("gives a transform above a number the text as sent, and one below it the number", () => {
		const received: Array<unknown> = [];
		const keep = ({ value }: { value: unknown }): unknown => {
			received.push(value);

			return value;
		};

		class QueryDto {
			@Transform(keep)
			@ApiPropertyNumber(COUNT_OPTIONS)
			@Transform(keep)
			public count?: unknown;
		}

		class InheritedQueryDto extends QueryDto {}

		for (const dto of [QueryDto, InheritedQueryDto]) {
			DtoRequestWireBindDto(dto, EApiDtoType.QUERY, "a test query");

			expect(read(dto, { count: "5" }).instance.count).toBe(5);
		}

		expect(received).toEqual(["5", 5, "5", 5]);
	});

	it("reads the nearest declaration of a property a query class redeclares", () => {
		class ListDto {
			@ApiPropertyString(NAMES_OPTIONS)
			public names?: unknown;
		}

		class SingleQueryDto extends ListDto {
			@ApiPropertyNumber(COUNT_OPTIONS)
			declare public names?: unknown;
		}

		DtoRequestWireBindDto(SingleQueryDto, EApiDtoType.QUERY, "a test query");

		expect(read(SingleQueryDto, { names: "5" }).instance.names).toBe(5);
	});

	it("lets a class without number, boolean or list properties serve a body and a query", () => {
		class TextDto {
			@ApiPropertyString({ description: "name", entity: RequestWireEntity, exampleValue: "a", format: EApiPropertyStringType.STRING, isRequired: false, maxLength: 5, minLength: 1, pattern: "/^.+$/" })
			public name?: string;
		}

		DtoRequestWireBindDto(TextDto, EApiDtoType.BODY, "the body of route a");

		expect(() => {
			DtoRequestWireBindDto(TextDto, EApiDtoType.QUERY, "the query of route b");
		}).not.toThrow();
	});

	it.each([
		["date", ApiPropertyDate({ description: "items", entity: RequestWireEntity, format: EApiPropertyDateType.DATE, identifier: EApiPropertyDateIdentifier.DATE, isArray: true, isRequired: false, isUniqueItems: false, maxItems: 5, minItems: 1 } as never), "2024-03-10"],
		["enum", ApiPropertyEnum({ description: "items", entity: RequestWireEntity, enum: { ACTIVE: "active" }, enumName: "RequestWireStatus", isArray: true, isRequired: false, isUniqueItems: false, maxItems: 5, minItems: 1 } as never), "active"],
		["string", ApiPropertyString({ description: "items", entity: RequestWireEntity, exampleValue: ["a"], format: EApiPropertyStringType.STRING, isArray: true, isRequired: false, isUniqueItems: false, maxItems: 5, maxLength: 5, minItems: 1, minLength: 1, pattern: "/^.+$/" }), "a"],
		["UUID", ApiPropertyUUID({ description: "items", entity: RequestWireEntity, isArray: true, isRequired: false, isUniqueItems: false, maxItems: 5, minItems: 1 } as never), "cccccccc-cccc-4ccc-8ccc-cccccccccccc"],
	])("takes a lone %s value of a list in a query class only, and refuses that class for a body", (_type: string, decorator: PropertyDecorator, value: string) => {
		class ListDto {
			public items?: Array<string>;
		}

		decorator(ListDto.prototype, "items");

		class ListQueryDto extends ListDto {}

		DtoRequestWireBindDto(ListQueryDto, EApiDtoType.QUERY, "the query of route a");
		DtoRequestWireBindDto(ListDto, EApiDtoType.BODY, "the body of route b");

		expect(read(ListQueryDto, { items: value })).toEqual({ errors: [], instance: { items: [value] } });
		expect(read(ListDto, { items: value }).errors).toEqual(["items"]);
		expect(read(ListDto, { items: [value] })).toEqual({ errors: [], instance: { items: [value] } });
		expect(() => {
			DtoRequestWireBindDto(ListQueryDto, EApiDtoType.BODY, "the body of route c");
		}).toThrow("DTO ListQueryDto is read from text in the query of route a and from a JSON body in the body of route c");
	});

	it.each([Object, String, Number, undefined, "text"])("ignores %s, which is no DTO class", (value: unknown) => {
		expect(() => {
			DtoRequestWireBindDto(value, EApiDtoType.QUERY, "a test query");
		}).not.toThrow();
	});
});
