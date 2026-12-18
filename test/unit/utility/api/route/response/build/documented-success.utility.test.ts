import "reflect-metadata";

import type { TApiRouteDocumentedResponse } from "@type/decorator/api/route";

import { HttpStatus } from "@nestjs/common";
import { ApiRouteBuildDocumentedSuccessResponse } from "@utility/api/route/response";
import { describe, expect, it } from "vitest";

class DocumentedAcceptedDto {}

const MEDIA_TYPES: Array<string> = ["application/vnd.casino+json", "text/csv"];

const ROUTE_NAME: string = "CasinoController.execute";

describe("ApiRouteBuildDocumentedSuccessResponse", () => {
	it("documents a 2xx class type under every route media type as a component reference", () => {
		const response: TApiRouteDocumentedResponse = { description: "Accepted", headers: { "X-Job": { schema: { type: "string" } } }, status: HttpStatus.ACCEPTED, type: DocumentedAcceptedDto };

		expect(ApiRouteBuildDocumentedSuccessResponse(response, MEDIA_TYPES, ROUTE_NAME)).toEqual({
			models: [DocumentedAcceptedDto],
			response: {
				content: {
					"application/vnd.casino+json": { schema: { $ref: "#/components/schemas/DocumentedAcceptedDto" } },
					"text/csv": { schema: { $ref: "#/components/schemas/DocumentedAcceptedDto" } },
				},
				description: "Accepted",
				headers: { "X-Job": { schema: { type: "string" } } },
				status: HttpStatus.ACCEPTED,
			},
		});
	});

	it("resolves a lazy class type and registers the class it returns", () => {
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Accepted", status: HttpStatus.ACCEPTED, type: (): typeof DocumentedAcceptedDto => DocumentedAcceptedDto }, ["text/csv"], ROUTE_NAME)).toEqual({
			models: [DocumentedAcceptedDto],
			response: { content: { "text/csv": { schema: { $ref: "#/components/schemas/DocumentedAcceptedDto" } } }, description: "Accepted", status: HttpStatus.ACCEPTED },
		});
	});

	it("refuses a 2xx standardSchema under the route media types, naming the route and the status", () => {
		const standardSchema: never = { "~standard": { validate: (): object => ({}), vendor: "test", version: 1 } } as never;

		for (const response of [
			{ description: "Accepted", standardSchema, status: HttpStatus.ACCEPTED },
			{ description: "Accepted", example: { queued: true }, standardSchema, status: HttpStatus.ACCEPTED },
		] as Array<TApiRouteDocumentedResponse>) {
			expect(() => ApiRouteBuildDocumentedSuccessResponse(response, MEDIA_TYPES, ROUTE_NAME)).toThrow(
				"ApiMethod error: Route CasinoController.execute documents a 202 response with a standardSchema, which Swagger documents only as application/json, while documentation.response.mediaTypes sets application/vnd.casino+json, text/csv: give the entry a type or a schema, or replace the standardSchema with its own content",
			);
		}
	});

	it.each<{ label: string; mediaTypes: Array<string>; status: TApiRouteDocumentedResponse["status"] }>([
		{ label: "a 2xx response under the route media types", mediaTypes: MEDIA_TYPES, status: HttpStatus.ACCEPTED },
		{ label: "a 2xx response of a route without media types", mediaTypes: [], status: HttpStatus.ACCEPTED },
		{ label: "a 204 response", mediaTypes: MEDIA_TYPES, status: HttpStatus.NO_CONTENT },
		{ label: "an error response", mediaTypes: MEDIA_TYPES, status: HttpStatus.CONFLICT },
	])("refuses a standardSchema next to its own content on $label, which Swagger would rebuild from the standardSchema", ({ mediaTypes, status }: { mediaTypes: Array<string>; status: TApiRouteDocumentedResponse["status"] }) => {
		const standardSchema: never = { "~standard": { validate: (): object => ({}), vendor: "test", version: 1 } } as never;

		expect(() => ApiRouteBuildDocumentedSuccessResponse({ content: { "text/csv": { schema: { type: "string" } } }, description: "Documented", standardSchema, status }, mediaTypes, ROUTE_NAME)).toThrow(
			`ApiMethod error: Route CasinoController.execute documents a ${String(status)} response with both a standardSchema and its own content, and Swagger rebuilds that response from the standardSchema under the route media types (application/json unless @ApiProduces sets others), dropping the content: remove the standardSchema and keep the content, or remove the content`,
		);
	});

	it("keeps a standardSchema where the media types do not apply, and drops it from a 204", () => {
		const standardSchema: never = { "~standard": { validate: (): object => ({}), vendor: "test", version: 1 } } as never;

		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Accepted", standardSchema, status: HttpStatus.ACCEPTED }, [], ROUTE_NAME).response).toEqual({ description: "Accepted", standardSchema, status: HttpStatus.ACCEPTED });
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Conflict", standardSchema, status: HttpStatus.CONFLICT }, MEDIA_TYPES, ROUTE_NAME).response).toEqual({ description: "Conflict", standardSchema, status: HttpStatus.CONFLICT });
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Done", standardSchema, status: HttpStatus.NO_CONTENT }, MEDIA_TYPES, ROUTE_NAME).response).toEqual({ description: "Done", status: HttpStatus.NO_CONTENT });
	});

	it("documents a 2xx built-in type inline and registers no model", () => {
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Accepted", status: HttpStatus.ACCEPTED, type: String }, MEDIA_TYPES, ROUTE_NAME)).toEqual({
			models: [],
			response: { content: { "application/vnd.casino+json": { schema: { type: "string" } }, "text/csv": { schema: { type: "string" } } }, description: "Accepted", status: HttpStatus.ACCEPTED },
		});
	});

	it.each<{ label: string; response: TApiRouteDocumentedResponse }>([
		{ label: "the array shorthand", response: { description: "Accepted", status: HttpStatus.ACCEPTED, type: [DocumentedAcceptedDto] } },
		{ label: "isArray", response: { description: "Accepted", isArray: true, status: HttpStatus.ACCEPTED, type: DocumentedAcceptedDto } },
		{ label: "the array shorthand of a lazy type", response: { description: "Accepted", status: HttpStatus.ACCEPTED, type: [(): typeof DocumentedAcceptedDto => DocumentedAcceptedDto] } },
		{ label: "a lazy type returning the array shorthand", response: { description: "Accepted", status: HttpStatus.ACCEPTED, type: (): [typeof DocumentedAcceptedDto] => [DocumentedAcceptedDto] } },
	])("documents an array of a class through $label", ({ response }: { label: string; response: TApiRouteDocumentedResponse }) => {
		expect(ApiRouteBuildDocumentedSuccessResponse(response, ["text/csv"], ROUTE_NAME)).toEqual({
			models: [DocumentedAcceptedDto],
			response: { content: { "text/csv": { schema: { items: { $ref: "#/components/schemas/DocumentedAcceptedDto" }, type: "array" } } }, description: "Accepted", status: HttpStatus.ACCEPTED },
		});
	});

	it("documents a declared schema, a nullable reference and examples under the media types", () => {
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Partial", schema: { properties: { done: { type: "boolean" } }, type: "object" }, status: HttpStatus.PARTIAL_CONTENT }, ["text/csv"], ROUTE_NAME).response).toEqual({
			content: { "text/csv": { schema: { properties: { done: { type: "boolean" } }, type: "object" } } },
			description: "Partial",
			status: HttpStatus.PARTIAL_CONTENT,
		});
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Accepted", nullable: true, status: HttpStatus.ACCEPTED, type: DocumentedAcceptedDto }, ["text/csv"], ROUTE_NAME).response).toEqual({
			content: { "text/csv": { schema: { allOf: [{ $ref: "#/components/schemas/DocumentedAcceptedDto" }], nullable: true, type: "object" } } },
			description: "Accepted",
			status: HttpStatus.ACCEPTED,
		});
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Accepted", example: "queued", status: "2XX", type: String }, ["text/csv"], ROUTE_NAME).response).toEqual({
			content: { "text/csv": { example: "queued", schema: { type: "string" } } },
			description: "Accepted",
			status: "2XX",
		});
	});

	it("documents no content for a 204, whatever body it declares", () => {
		expect(ApiRouteBuildDocumentedSuccessResponse({ description: "Done", status: HttpStatus.NO_CONTENT, type: DocumentedAcceptedDto }, MEDIA_TYPES, ROUTE_NAME)).toEqual({ models: [], response: { description: "Done", status: HttpStatus.NO_CONTENT } });
	});

	it.each<{ label: string; mediaTypes: Array<string>; response: TApiRouteDocumentedResponse }>([
		{ label: "a response with its own content", mediaTypes: MEDIA_TYPES, response: { content: { "application/pdf": { schema: { format: "binary", type: "string" } } }, description: "Receipt", status: HttpStatus.CREATED } },
		{ label: "an error response", mediaTypes: MEDIA_TYPES, response: { description: "Missing", status: HttpStatus.NOT_FOUND, type: DocumentedAcceptedDto } },
		{ label: "a redirect", mediaTypes: MEDIA_TYPES, response: { description: "Moved", status: HttpStatus.FOUND } },
		{ label: "a 2xx response with no body", mediaTypes: MEDIA_TYPES, response: { description: "Accepted", status: HttpStatus.ACCEPTED } },
		{ label: "a route without media types", mediaTypes: [], response: { description: "Accepted", status: HttpStatus.ACCEPTED, type: DocumentedAcceptedDto } },
	])("keeps $label as declared, as a copy", ({ mediaTypes, response }: { label: string; mediaTypes: Array<string>; response: TApiRouteDocumentedResponse }) => {
		const result = ApiRouteBuildDocumentedSuccessResponse(response, mediaTypes, ROUTE_NAME);

		expect(result).toEqual({ models: [], response });
		expect(result.response).not.toBe(response);
	});
});
