import type { IApiGetListResponseResult } from "@interface/decorator/api/get-list";

import { EApiRouteType } from "@enum/decorator/api";
import { ApiRouteResponseIsListEnvelope } from "@utility/api/route/response/is-list-envelope.utility";

const TOTAL_EXACTNESS_PROPERTY: keyof IApiGetListResponseResult<unknown> = "isTotalCountExact";

/**
 * Gives the final envelope of a PAGE route the `isTotalCountExact` of its read when a subscriber or a transformer left it out, so a client never takes a total cut at the ceiling for an exact one.
 * A boolean that is there stays. The envelope itself is not changed, because a subscriber may have frozen it.
 * @param {unknown} response - Final response of the route.
 * @param {boolean} isTotalCountExact - Whether the read counted every matching row.
 * @returns {unknown} The response itself when it says so already or is no list envelope, otherwise a copy that does.
 */
export function ApiRouteResponseCompleteTotalExactness(response: unknown, isTotalCountExact: boolean): unknown {
	if (!ApiRouteResponseIsListEnvelope(response, EApiRouteType.GET_LIST) || typeof Reflect.get(response, TOTAL_EXACTNESS_PROPERTY) === "boolean") {
		return response;
	}

	return Object.create(Object.getPrototypeOf(response) as null | object, {
		...Object.getOwnPropertyDescriptors(response),
		// eslint-disable-next-line @elsikora/typescript/naming-convention
		[TOTAL_EXACTNESS_PROPERTY]: { configurable: true, enumerable: true, value: isTotalCountExact, writable: true },
	}) as unknown;
}
