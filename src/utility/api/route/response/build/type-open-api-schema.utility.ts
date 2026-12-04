import type { IApiRouteResponseOpenApiSchema } from "@interface/utility";
import type { Type } from "@nestjs/common";
import type { TSwaggerSchemaObject } from "@type/swagger";

import { getSchemaPath } from "@nestjs/swagger";
import { ApiRouteResolveLazyResponseType } from "@utility/api/route/response/resolve-lazy-type.utility";

import { ApiRouteBuildBuiltInResponseOpenApiSchema } from "./built-in-open-api-schema.utility";

/**
 * Builds the OpenAPI schema of a response type that a success response documents under its own media types.
 * A built-in type is documented inline as Swagger documents it for `ApiResponse({ type })`; a class becomes a component reference, and the class is returned so the caller registers it as an extra model; a schema name becomes a component reference. A lazy type such as `() => Dto` is resolved first.
 * @param {unknown} configuredType - Configured response type: a class, a lazy function returning one, a built-in constructor, a primitive type name, or a schema name.
 * @returns {IApiRouteResponseOpenApiSchema | undefined} The schema and the class to register, or undefined when the type is neither a class nor a string.
 */
export function ApiRouteBuildTypeResponseOpenApiSchema(configuredType: unknown): IApiRouteResponseOpenApiSchema | undefined {
	const type: unknown = ApiRouteResolveLazyResponseType(configuredType);
	const builtInSchema: TSwaggerSchemaObject | undefined = ApiRouteBuildBuiltInResponseOpenApiSchema(type);

	if (builtInSchema) {
		return { schema: builtInSchema };
	}

	if (typeof type === "string") {
		return { schema: { $ref: getSchemaPath(type) } };
	}

	if (typeof type === "function") {
		return { model: type as Type<unknown>, schema: { $ref: getSchemaPath(type) } };
	}

	return undefined;
}
