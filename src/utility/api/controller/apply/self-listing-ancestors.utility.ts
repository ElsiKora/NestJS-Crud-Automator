import type { TApiControllerRouteHandler } from "@type/utility/api/controller";

import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { ApiExtraModels } from "@nestjs/swagger";
import { ApiControllerCollectRouteMethods, ApiControllerGetOwnRouteMethod } from "@utility/api/controller/apply/route-methods.utility";
import { ApiRouteGetSelfListingAncestors } from "@utility/api/route/get-self-listing-ancestors.utility";

/**
 * Registers, as extra models of each route, the self-listing parent classes that the route's schemas reach and the route does not register yet (see `ApiRouteGetSelfListingAncestors`).
 * The route decorators register them already, but an `ApiPropertyObject` whose `entity` resolves only after its module has loaded, as in a circular import, decorates in a microtask after them, so its property was not there to walk.
 * `@ApiController` calls it again when the class is instantiated and at the startup check, when every deferred decorator has run and before Swagger reads the routes.
 * @param {{ prototype: object }} target - Controller class.
 * @param {object} target.prototype - Prototype of the controller class.
 * @returns {void}
 */
export function ApiControllerApplySelfListingAncestors(target: { prototype: object }): void {
	for (const [methodName, route] of ApiControllerCollectRouteMethods(target.prototype)) {
		const handler: TApiControllerRouteHandler = route.handler;
		const extraModels: Array<unknown> = (Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.EXTRA_MODELS, handler) as Array<unknown> | undefined) ?? [];
		const responses: Record<string, { type?: unknown }> = (Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.RESPONSES, handler) as Record<string, { type?: unknown }> | undefined) ?? {};
		const parameters: Array<{ type?: unknown }> = (Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.PARAMETERS, handler) as Array<{ type?: unknown }> | undefined) ?? [];
		const routeTypes: Array<unknown> = [...extraModels, ...Object.values(responses).map((response: { type?: unknown }): unknown => response.type), ...parameters.map((parameter: { type?: unknown }): unknown => parameter.type)];
		const missing: Array<unknown> = ApiRouteGetSelfListingAncestors(routeTypes).filter((ancestor: unknown): boolean => !extraModels.includes(ancestor));

		if (missing.length === 0) {
			continue;
		}

		// An inherited route gets a method of its own, so the class that declares it and its other subclasses keep their documents.
		const own: { descriptor: PropertyDescriptor; handler: TApiControllerRouteHandler } = ApiControllerGetOwnRouteMethod(target.prototype, methodName, route);

		ApiExtraModels(...(missing as Array<new (...arguments_: Array<never>) => unknown>))(target.prototype, methodName, own.descriptor);
	}
}
