import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiRouteSubscriberProperties } from "@interface/decorator/api/subscriber";

/**
 * Resolves a controller a route subscriber names in `controllers`: the class itself, or what its factory returns.
 * @param {NonNullable<IApiRouteSubscriberProperties<IApiBaseEntity>["controllers"]>[number]} reference - Controller class, or a factory that returns it.
 * @returns {new (...arguments_: Array<unknown>) => unknown} The controller class.
 */
export function ResolveSubscriberController(reference: NonNullable<IApiRouteSubscriberProperties<IApiBaseEntity>["controllers"]>[number]): new (...arguments_: Array<unknown>) => unknown {
	const isController: boolean = typeof reference === "function" && "prototype" in reference;

	return isController ? (reference as new (...arguments_: Array<unknown>) => unknown) : (reference as () => new (...arguments_: Array<unknown>) => unknown)();
}
