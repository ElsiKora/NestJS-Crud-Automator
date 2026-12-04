import type { ApiResponseOptions } from "@nestjs/swagger";

/**
 * One response a route documents in `documentation.response.statuses`, next to its primary success response.
 */
export type TApiRouteDocumentedResponse = { status: NonNullable<ApiResponseOptions["status"]> } & ApiResponseOptions;
