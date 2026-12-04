import "reflect-metadata";

import { ApiRouteBuildTypeResponseOpenApiSchema } from "@utility/api/route/response";
import { describe, expect, it } from "vitest";

class TypeSchemaResponseDto {}

describe("ApiRouteBuildTypeResponseOpenApiSchema", () => {
	it("references a class as a component and returns it as the model to register", () => {
		expect(ApiRouteBuildTypeResponseOpenApiSchema(TypeSchemaResponseDto)).toEqual({ model: TypeSchemaResponseDto, schema: { $ref: "#/components/schemas/TypeSchemaResponseDto" } });
	});

	it.each<{ expected: Record<string, string>; type: unknown }>([
		{ expected: { type: "string" }, type: String },
		{ expected: { type: "number" }, type: Number },
		{ expected: { type: "boolean" }, type: Boolean },
		{ expected: { type: "object" }, type: Object },
		{ expected: { type: "array" }, type: Array },
		{ expected: { format: "date-time", type: "string" }, type: Date },
		{ expected: { format: "int64", type: "integer" }, type: BigInt },
		{ expected: { type: "string" }, type: "string" },
		{ expected: { type: "integer" }, type: "integer" },
	])("documents the built-in type $type inline with no model", ({ expected, type }: { expected: Record<string, string>; type: unknown }) => {
		expect(ApiRouteBuildTypeResponseOpenApiSchema(type)).toEqual({ schema: expected });
	});

	it("resolves a lazy class type and returns the class as the model", () => {
		expect(ApiRouteBuildTypeResponseOpenApiSchema((): typeof TypeSchemaResponseDto => TypeSchemaResponseDto)).toEqual({ model: TypeSchemaResponseDto, schema: { $ref: "#/components/schemas/TypeSchemaResponseDto" } });
		expect(ApiRouteBuildTypeResponseOpenApiSchema([(): typeof TypeSchemaResponseDto => TypeSchemaResponseDto][0])).toEqual({ model: TypeSchemaResponseDto, schema: { $ref: "#/components/schemas/TypeSchemaResponseDto" } });
	});

	it("references a schema name as a component with no model", () => {
		expect(ApiRouteBuildTypeResponseOpenApiSchema("NamedSchema")).toEqual({ schema: { $ref: "#/components/schemas/NamedSchema" } });
	});

	it("returns undefined for no type", () => {
		expect(ApiRouteBuildTypeResponseOpenApiSchema(undefined)).toBeUndefined();
	});
});
