import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";

import { Body, Controller, Get, Post, Query } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { ApiOkResponse, DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiPropertyBoolean, ApiPropertyDate, ApiPropertyEnum, ApiPropertyNumber, ApiPropertyObject, ApiPropertyString, ApiPropertyUUID, DtoGenerateGetListResponse, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyNumberType, EApiPropertyStringType } from "../../src/index";

import { expectEveryArrayKeywordAtItsPlace } from "./expect-every-array-keyword-at-its-place";
import { expectEveryReferenceToResolve } from "./expect-every-reference-to-resolve";

enum EArrayItemsKind {
	CAT = "cat",
	DOG = "dog",
}

class ArrayItemsEntity {}

const BOUNDS = { isArray: true, isUniqueItems: false, maxItems: 5, minItems: 1 } as const;
const REQUEST = { ...BOUNDS, entity: ArrayItemsEntity, isRequired: true } as const;

class ArrayItemsCatDto {
	@ApiPropertyEnum({ description: "kind", entity: ArrayItemsEntity, enum: EArrayItemsKind, enumName: "EArrayItemsKind", isRequired: true } as never)
	public kind!: EArrayItemsKind;
}

class ArrayItemsDogDto {
	@ApiPropertyEnum({ description: "kind", entity: ArrayItemsEntity, enum: EArrayItemsKind, enumName: "EArrayItemsKind", isRequired: true } as never)
	public kind!: EArrayItemsKind;
}

const PET = { discriminator: { mapping: { cat: ArrayItemsCatDto, dog: ArrayItemsDogDto }, propertyName: "kind" }, type: [ArrayItemsCatDto, ArrayItemsDogDto] };

class ArrayItemsScalarsDto {
	@ApiPropertyBoolean({ ...REQUEST, description: "flags" } as never)
	public flags!: Array<boolean>;

	@ApiPropertyDate({ ...REQUEST, format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT } as never)
	public dates!: Array<Date>;

	@ApiPropertyEnum({ ...REQUEST, description: "kinds", enum: EArrayItemsKind } as never)
	public kinds!: Array<EArrayItemsKind>;

	@ApiPropertyNumber({ ...REQUEST, description: "prices", exampleValue: [1.5], format: EApiPropertyNumberType.DOUBLE, maximum: 100, minimum: 0, multipleOf: 0.5 } as never)
	public prices!: Array<number>;

	@ApiPropertyNumber({ ...REQUEST, description: "ranks", exampleValue: [5], format: EApiPropertyNumberType.INTEGER, maximum: 100, minimum: 0, multipleOf: 5 } as never)
	public ranks!: Array<number>;

	@ApiPropertyString({ ...REQUEST, description: "names", exampleValue: ["abc"], format: EApiPropertyStringType.STRING, maxLength: 9, minLength: 1, pattern: "/^[a-z]+$/" } as never)
	public names!: Array<string>;

	@ApiPropertyUUID({ ...REQUEST, description: "ids" } as never)
	public ids!: Array<string>;
}

class ArrayItemsBodyDto extends ArrayItemsScalarsDto {
	@ApiPropertyObject({ ...REQUEST, ...PET, description: "pets", shouldValidateNested: true } as never)
	public pets!: Array<ArrayItemsCatDto | ArrayItemsDogDto>;

	@ApiPropertyObject({ ...PET, description: "pet", entity: ArrayItemsEntity, isRequired: true, shouldValidateNested: true } as never)
	public pet!: ArrayItemsCatDto | ArrayItemsDogDto;
}

const ArrayItemsPageDto = DtoGenerateGetListResponse(ArrayItemsEntity as never, PET as never, "ArrayItemsPageDTO");

@Controller("array-items")
class ArrayItemsController {
	@Get()
	@ApiOkResponse({ type: ArrayItemsPageDto })
	public list(@Query() _query: ArrayItemsScalarsDto): void {}

	@Post()
	public create(@Body() _body: ArrayItemsBodyDto): void {}
}

type TSchema = Record<string, unknown> & { items: Record<string, unknown> };

const MAPPING = { cat: "#/components/schemas/ArrayItemsCatDto", dog: "#/components/schemas/ArrayItemsDogDto" };
const ONE_OF = [{ $ref: MAPPING.cat }, { $ref: MAPPING.dog }];

describe("OpenAPI array items (E2E)", () => {
	let app: INestApplication;
	let document: OpenAPIObject;

	const property = (component: string, name: string): TSchema => (document.components?.schemas?.[component] as { properties: Record<string, TSchema> }).properties[name] as TSchema;
	const parameter = (name: string): TSchema => (document.paths["/array-items"]?.get?.parameters as unknown as Array<{ name: string; schema: TSchema }>).find((candidate: { name: string }): boolean => candidate.name === name)?.schema as TSchema;

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({ controllers: [ArrayItemsController] }).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
	});

	afterAll(async () => {
		await app?.close();
	});

	it("states every keyword of one value at the items of an array", () => {
		expectEveryArrayKeywordAtItsPlace(document);
		expectEveryReferenceToResolve(document);
	});

	it.each([
		["ranks", { format: "int32", maximum: 100, minimum: 0, multipleOf: 5, type: "integer" }],
		["prices", { format: "double", maximum: 100, minimum: 0, multipleOf: 0.5, type: "number" }],
	])("describes each number of %s in a body and in a query alike", (name: string, items: Record<string, unknown>) => {
		for (const schema of [property("ArrayItemsBodyDto", name), parameter(name)]) {
			expect(schema).toMatchObject({ maxItems: 5, minItems: 1, type: "array" });
			expect(schema.items).toEqual(items);
		}
	});

	it("puts the discriminator beside the forms it selects, in a list response, a request array and a single value", () => {
		const discriminator = { mapping: MAPPING, propertyName: "kind" };

		expect(property("ArrayItemsPageDTO", "items").items).toMatchObject({ discriminator, oneOf: ONE_OF });
		expect(property("ArrayItemsBodyDto", "pets").items).toMatchObject({ discriminator, oneOf: ONE_OF });
		expect(property("ArrayItemsBodyDto", "pet")).toMatchObject({ discriminator, oneOf: ONE_OF });
	});

	it("allows an empty page and a total above one page", () => {
		expect(property("ArrayItemsPageDTO", "items")).toMatchObject({ maxItems: 100, minItems: 0 });
		expect(property("ArrayItemsPageDTO", "count")).toMatchObject({ maximum: 100, minimum: 0 });
		expect(property("ArrayItemsPageDTO", "totalCount")).toMatchObject({ maximum: 10_000, minimum: 0 });
		expect(property("ArrayItemsPageDTO", "totalPages")).toMatchObject({ maximum: 10_000, minimum: 0 });
	});
});
