import type { Type } from "@nestjs/common";

import { API_ROUTE_OWNER_METADATA_KEY } from "./metadata-key.constant";

/**
 * Names a route as `Controller.method` for a startup error, whatever the decorator was applied to.
 * A custom route decorates the controller prototype; a generated route decorates its handler function, which names its controller through `ApiRouteOwnerSet`.
 * @param {object} target - Target the method decorator was applied to: a controller prototype, a generated handler function, or the class of a static method.
 * @param {string | symbol} propertyKey - Method name.
 * @returns {string} Controller and method of the route.
 */
export function ApiRouteOwnerGetName(target: object, propertyKey: string | symbol): string {
	const owner: Type<unknown> | undefined = Reflect.getOwnMetadata(API_ROUTE_OWNER_METADATA_KEY, target) as Type<unknown> | undefined;
	let controllerName: string = target.constructor.name;

	if (owner) {
		controllerName = owner.name;
	} else if (typeof target === "function") {
		controllerName = target.name;
	}

	return `${controllerName}.${String(propertyKey)}`;
}
