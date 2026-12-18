import type { Type } from "@nestjs/common";

import { API_ROUTE_OWNER_METADATA_KEY } from "./metadata-key.constant";

/**
 * Stores the controller class that owns a generated route on the handler function.
 * A generated route decorates the handler function itself, so a decorator applied to it sees the function and not the controller prototype.
 * @param {object} handler - Exact generated handler function.
 * @param {Type<unknown>} controller - Controller class that owns the route.
 * @returns {void}
 */
export function ApiRouteOwnerSet(handler: object, controller: Type<unknown>): void {
	Reflect.defineMetadata(API_ROUTE_OWNER_METADATA_KEY, controller, handler);
}
