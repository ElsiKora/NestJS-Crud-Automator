import type { Type } from "@nestjs/common";
import type { TApiRouteDocumentedResponse } from "@type/decorator/api/route";

export interface IApiRouteResponseDocumentedSuccess {
	models: Array<Type<unknown>>;
	response: TApiRouteDocumentedResponse;
}
