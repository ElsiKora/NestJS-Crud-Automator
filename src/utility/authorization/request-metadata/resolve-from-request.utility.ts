import type { EApiControllerGetListQueryPaginationMode } from "@enum/decorator/api";
import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiAuthenticationRequest } from "@interface/api/authentication-request.interface";
import type { IApiAuthorizationRequestMetadata } from "@interface/class/api/authorization";

import { AUTHORIZATION_DECISION_METADATA_CONSTANT } from "@constant/class/authorization";

/**
 * Reads the request metadata the authorization guard evaluated the decision of a request with: the same frozen object, so a second evaluation in the request reads the same headers, path values and `time`. The `body` and `query` are the objects of the request and `time` is a `Date`, which cannot be frozen: do not mutate them.
 * Nothing rebuilds it: without a guard that ran on the request, there is none.
 * @template E - Entity type
 * @template M - Pagination mode of the query
 * @param {IApiAuthenticationRequest} [authenticationRequest] - Request object bound to the route handler.
 * @returns {Readonly<IApiAuthorizationRequestMetadata<E, M>> | undefined} The request metadata, or undefined when no authorization guard ran.
 */
export function AuthorizationRequestMetadataResolveFromRequest<E extends IApiBaseEntity, M extends EApiControllerGetListQueryPaginationMode = EApiControllerGetListQueryPaginationMode.PAGE>(authenticationRequest?: IApiAuthenticationRequest): Readonly<IApiAuthorizationRequestMetadata<E, M>> | undefined {
	if (!authenticationRequest) {
		return undefined;
	}

	return (authenticationRequest as unknown as Record<string, unknown>)[AUTHORIZATION_DECISION_METADATA_CONSTANT.REQUEST_METADATA_KEY] as Readonly<IApiAuthorizationRequestMetadata<E, M>> | undefined;
}
