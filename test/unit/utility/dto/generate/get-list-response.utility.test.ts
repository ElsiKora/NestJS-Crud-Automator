import "reflect-metadata";

import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { DtoGenerateGetListResponse } from "@utility/dto/generate/get-list";
import { describe, expect, it } from "vitest";

class ListEntity {
	public id?: string;
}

describe("DtoGenerateGetListResponse", () => {
	it("creates a named list response DTO", () => {
		const dto = DtoGenerateGetListResponse(ListEntity, ListEntity, "CustomListDTO");

		expect(dto.name).toBe("CustomListDTO");
	});

	it("decorates list response properties", () => {
		const dto = DtoGenerateGetListResponse(ListEntity, ListEntity, "DecoratedListDTO");

		const metadata = Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, dto.prototype, "items");
		expect(metadata).toBeDefined();
	});

	it("bounds the envelope by what a generated route answers, an empty list and the count ceiling included", () => {
		const dto = DtoGenerateGetListResponse(ListEntity, ListEntity, "BoundedListDTO");
		const readMetadata = (property: string): Record<string, unknown> => Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, dto.prototype, property) as Record<string, unknown>;

		expect(readMetadata("count")).toMatchObject({ maximum: 100, minimum: 0 });
		expect(readMetadata("currentPage")).toMatchObject({ maximum: 100, minimum: 0 });
		expect(readMetadata("items")).toMatchObject({ maxItems: 100, minItems: 0 });
		expect(readMetadata("totalCount")).toMatchObject({ maximum: 10_000, minimum: 0 });
		expect(readMetadata("totalPages")).toMatchObject({ maximum: 10_000, minimum: 0 });
		expect(readMetadata("isTotalCountExact")).toMatchObject({ nullable: false, type: "boolean" });
	});
});
