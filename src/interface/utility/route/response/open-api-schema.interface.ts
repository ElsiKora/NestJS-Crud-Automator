import type { Type } from "@nestjs/common";
import type { TSwaggerReferenceObject, TSwaggerSchemaObject } from "@type/swagger";

export interface IApiRouteResponseOpenApiSchema {
	model?: Type<unknown>;
	schema: TSwaggerReferenceObject | TSwaggerSchemaObject;
}
