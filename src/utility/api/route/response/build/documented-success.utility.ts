import type { IApiRouteResponseDocumentedSuccess, IApiRouteResponseOpenApiSchema } from "@interface/utility";
import type { Type } from "@nestjs/common";
import type { ApiResponseCommonMetadata, ApiResponseExamples, ApiResponseSchemaHost } from "@nestjs/swagger";
import type { TApiRouteDocumentedResponse } from "@type/decorator/api/route";
import type { TSwaggerReferenceObject, TSwaggerSchemaObject } from "@type/swagger";

import { HttpStatus } from "@nestjs/common";
import { ApiRouteResolveLazyResponseType } from "@utility/api/route/response/resolve-lazy-type.utility";
import { ErrorException } from "@utility/error/exception.utility";

import { ApiRouteBuildTypeResponseOpenApiSchema } from "./type-open-api-schema.utility";

// Numeric bounds of the documented statuses, so a status of `number | string` compares without an enum assertion.
const RESPONSE_STATUS: { readonly NO_CONTENT: number; readonly SUCCESS_END: number; readonly SUCCESS_START: number } = {
	NO_CONTENT: HttpStatus.NO_CONTENT,
	SUCCESS_END: HttpStatus.AMBIGUOUS,
	SUCCESS_START: HttpStatus.OK,
};

const RESPONSE_BODY_KEYS: ReadonlySet<string> = new Set<string>(["example", "examples", "isArray", "nullable", "schema", "standardSchema", "type"]);

/**
 * Documents one response a route lists in `documentation.response.statuses` under the media types the route configures for its success response.
 * A 2xx response that documents a body (a type, a lazy type, a schema, or an example) gets that body under every configured media type, built as the primary success response builds it: a class as a component reference, a built-in type inline.
 * A 204 response documents no content. A response that brings its own `content`, a response of any other status, and every response of a route without configured media types stay as declared, so error responses keep the JSON the package sends.
 * A 2xx response with a `standardSchema` fails startup, because Swagger converts that schema only under `application/json`.
 * A response of any status with both a `standardSchema` and its own `content` fails startup, because Swagger rebuilds that response from the `standardSchema` under the route media types (`application/json` unless `@ApiProduces` sets others) and drops the content.
 * @param {TApiRouteDocumentedResponse} response - Response the route documents.
 * @param {ReadonlyArray<string>} mediaTypes - Media types the route configures in `documentation.response.mediaTypes`.
 * @param {string} routeName - Controller and method of the route, for the startup error.
 * @returns {IApiRouteResponseDocumentedSuccess} A copy of the response to pass to `ApiResponse`, and the classes to register as extra models.
 * @throws {Error} When a response declares both a `standardSchema` and its own `content`, or a 2xx response other than a 204 without its own content declares a `standardSchema`.
 */
export function ApiRouteBuildDocumentedSuccessResponse(response: TApiRouteDocumentedResponse, mediaTypes: ReadonlyArray<string>, routeName: string): IApiRouteResponseDocumentedSuccess {
	const declaredStandardSchema: unknown = (response as Pick<ApiResponseCommonMetadata, "standardSchema">).standardSchema;

	if (declaredStandardSchema !== undefined && response.content !== undefined) {
		throw ErrorException(`ApiMethod error: Route ${routeName} documents a ${String(response.status)} response with both a standardSchema and its own content, and Swagger rebuilds that response from the standardSchema under the route media types (application/json unless @ApiProduces sets others), dropping the content: remove the standardSchema and keep the content, or remove the content`);
	}

	if (mediaTypes.length === 0 || response.content !== undefined || !isSuccessStatus(response.status)) {
		return { models: [], response: { ...response } };
	}

	const responseWithoutBody: TApiRouteDocumentedResponse = Object.fromEntries(Object.entries(response).filter(([key]: [string, unknown]): boolean => !RESPONSE_BODY_KEYS.has(key))) as TApiRouteDocumentedResponse;

	// A 204 response has no body, so it documents no content.
	if (response.status === RESPONSE_STATUS.NO_CONTENT) {
		return { models: [], response: responseWithoutBody };
	}

	const body: { example?: unknown; examples?: Record<string, ApiResponseExamples> } & ApiResponseCommonMetadata & Partial<Pick<ApiResponseSchemaHost, "schema">> = response;

	if (declaredStandardSchema !== undefined) {
		throw ErrorException(`ApiMethod error: Route ${routeName} documents a ${String(response.status)} response with a standardSchema, which Swagger documents only as application/json, while documentation.response.mediaTypes sets ${mediaTypes.join(", ")}: give the entry a type or a schema, or replace the standardSchema with its own content`);
	}

	const models: Array<Type<unknown>> = [];
	const declaredType: unknown = ApiRouteResolveLazyResponseType(body.type);
	const isArrayShorthand: boolean = Array.isArray(declaredType);
	const itemType: unknown = Array.isArray(declaredType) ? (declaredType as ReadonlyArray<unknown>)[0] : declaredType;
	let schema: TSwaggerReferenceObject | TSwaggerSchemaObject | undefined = body.schema;

	if (!schema && itemType !== undefined) {
		const typeSchema: IApiRouteResponseOpenApiSchema | undefined = ApiRouteBuildTypeResponseOpenApiSchema(itemType);

		if (typeSchema?.model) {
			models.push(typeSchema.model);
		}

		if (typeSchema) {
			schema = isArrayShorthand || body.isArray === true ? { items: typeSchema.schema, type: "array" } : typeSchema.schema;
		}
	}

	if (schema && body.nullable === true) {
		// A reference takes no sibling keywords in OpenAPI 3.0, and `nullable` has no effect without a `type`, so a nullable reference becomes an object of `allOf` the reference.
		// eslint-disable-next-line @elsikora/typescript/naming-convention
		schema = "$ref" in schema ? { allOf: [schema], nullable: true, type: "object" } : { ...schema, nullable: true };
	}

	const mediaTypeObject: NonNullable<TApiRouteDocumentedResponse["content"]>[string] = {
		...(schema ? { schema } : {}),
		...("example" in body ? { example: body.example } : {}),
		...(body.examples ? { examples: body.examples } : {}),
	};

	// A response that documents no body, such as a 202 with a description only, documents no content.
	if (Object.keys(mediaTypeObject).length === 0) {
		return { models: [], response: { ...response } };
	}

	return {
		models,
		response: {
			...responseWithoutBody,
			content: Object.fromEntries(mediaTypes.map((mediaType: string): [string, NonNullable<TApiRouteDocumentedResponse["content"]>[string]] => [mediaType, mediaTypeObject])),
		},
	};
}

/**
 * Checks whether a documented response status is a success status.
 * @param {TApiRouteDocumentedResponse["status"]} status - Documented response status.
 * @returns {boolean} Whether the status is a 2xx code or the `2XX` range.
 */
function isSuccessStatus(status: TApiRouteDocumentedResponse["status"]): boolean {
	if (typeof status === "number") {
		return status >= RESPONSE_STATUS.SUCCESS_START && status < RESPONSE_STATUS.SUCCESS_END;
	}

	return status === "2XX";
}
