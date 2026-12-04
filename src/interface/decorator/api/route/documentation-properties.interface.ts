import type { ApiHeaderOptions } from "@nestjs/swagger";
import type { TApiRouteDocumentedResponse } from "@type/decorator/api/route";

export interface IApiRouteDocumentationProperties {
	description?: string;
	operationId?: string;
	request?: {
		headers?: Array<ApiHeaderOptions>;
		mediaTypes?: Array<string>;
	};
	response?: {
		mediaTypes?: Array<string>;
		statuses?: Array<TApiRouteDocumentedResponse>;
	};
	summary?: string;
}
