import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerProperties } from "@interface/decorator/api";
import type { IApiControllerRouteFunction } from "@interface/utility/route/function.interface";

import { ApiControllerGeneratedDisabledFunction } from "@class/api/controller/generated/disabled-function.class";
import { ApiControllerGeneratedFunctionCapability } from "@class/api/controller/generated/function-capability.class";
import { EApiControllerGetListQueryPaginationMode, EApiControllerRequestTarget, EApiFunctionTransactionMode, EApiFunctionType, EApiRouteType } from "@enum/decorator/api";
import { ErrorException } from "@utility/error/exception.utility";

const WRITE_FAILURE: string = "when it writes";

const GET_FUNCTION: IApiControllerRouteFunction = { decorator: "@ApiFunctionGet", failure: "when it reads its response, after any write it made", functionType: EApiFunctionType.GET, purpose: "reads its response through" };

/**
 * Service functions each generated route calls, in the order it calls them.
 */
const ROUTE_FUNCTIONS: ReadonlyArray<[EApiRouteType, ReadonlyArray<IApiControllerRouteFunction>]> = [
	[EApiRouteType.CREATE, [{ decorator: "@ApiFunctionCreate", failure: WRITE_FAILURE, functionType: EApiFunctionType.CREATE, purpose: "writes through" }, GET_FUNCTION]],
	[EApiRouteType.DELETE, [{ decorator: "@ApiFunctionDelete", failure: WRITE_FAILURE, functionType: EApiFunctionType.DELETE, purpose: "writes through" }]],
	[EApiRouteType.GET, [GET_FUNCTION]],
	[EApiRouteType.PARTIAL_UPDATE, [{ decorator: "@ApiFunctionUpdate", failure: WRITE_FAILURE, functionType: EApiFunctionType.UPDATE, purpose: "writes through" }, GET_FUNCTION]],
	[EApiRouteType.UPDATE, [{ decorator: "@ApiFunctionUpdate", failure: WRITE_FAILURE, functionType: EApiFunctionType.UPDATE, purpose: "writes through" }, GET_FUNCTION]],
];

/**
 * Refuses a controller whose generated route calls a service function it cannot run.
 * Every function the route calls must be protected by its built-in decorator, and must be able to run in the transaction the route holds: MANDATORY needs the transaction that a REQUIRED or MANDATORY route holds, and NONE refuses it.
 * A generated CREATE route always holds a transaction, because it checks the row it stored before it commits, so it refuses route mode NONE and a NONE function under any route mode.
 * No enabled route may call a function `@ApiService` disables with `generation.isEnabled: false`: a GET_LIST route calls GET_MANY in CURSOR pagination and GET_LIST otherwise.
 * @param {IApiControllerProperties<E>} properties - Properties of the controller.
 * @param {object} service - The `service` of the controller, whose repository the bootstrap already checked.
 * @param {string} controllerName - Controller named in the error.
 * @template E - The entity type
 * @throws {Error} When an enabled route calls a function the service disables, an enabled CREATE route runs in mode NONE, or an enabled route calls a function the service does not protect with its built-in decorator, a plain override included, or one in a transaction mode it cannot run in.
 */
export function ApiControllerAssertRouteFunctions<E extends IApiBaseEntity>(properties: IApiControllerProperties<E>, service: object, controllerName: string): void {
	const serviceName: string = service.constructor.name;
	const listRoute: IApiControllerProperties<E>["routes"][EApiRouteType.GET_LIST] = properties.routes[EApiRouteType.GET_LIST];

	if (listRoute?.generation?.isEnabled !== false) {
		const listFunctionType: EApiFunctionType = listRoute?.request?.[EApiControllerRequestTarget.QUERY]?.pagination?.mode === EApiControllerGetListQueryPaginationMode.CURSOR ? EApiFunctionType.GET_MANY : EApiFunctionType.GET_LIST;

		ApiControllerAssertRouteFunctionEnabled(service, listFunctionType, controllerName, EApiRouteType.GET_LIST, "reads through");
	}

	for (const [routeType, routeFunctions] of ROUTE_FUNCTIONS) {
		if (properties.routes[routeType]?.generation?.isEnabled === false) {
			continue;
		}

		const routeMode: EApiFunctionTransactionMode = properties.routes[routeType]?.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS;
		const isCreate: boolean = routeType === EApiRouteType.CREATE;

		if (isCreate && routeMode === EApiFunctionTransactionMode.NONE) {
			throw ErrorException(`Controller "${controllerName}" route "${routeType}" runs in transaction mode NONE, but a generated create always runs in a transaction, because it checks the row it stored before it commits. Set the route transaction mode to SUPPORTS, REQUIRED or MANDATORY.`);
		}

		const isTransactionHeld: boolean = isCreate || routeMode === EApiFunctionTransactionMode.MANDATORY || routeMode === EApiFunctionTransactionMode.REQUIRED;

		for (const routeFunction of routeFunctions) {
			const { decorator, failure, functionType, purpose }: IApiControllerRouteFunction = routeFunction;
			let functionMode: EApiFunctionTransactionMode;

			ApiControllerAssertRouteFunctionEnabled(service, functionType, controllerName, routeType, purpose);

			try {
				functionMode = ApiControllerGeneratedFunctionCapability.resolveTransactionMode(service, functionType, functionType, properties.entity);
			} catch {
				// A built-in decorator replaces the body of the method it decorates, so a plain override must move its logic elsewhere rather than gain the decorator.
				if (typeof Reflect.get(service, functionType) === "function") {
					throw ErrorException(
						`Controller "${controllerName}" route "${routeType}" ${purpose} the ${functionType.toUpperCase()} function of service "${serviceName}", but its ${functionType} method is a plain method, not the ${functionType.toUpperCase()} function protected by its built-in decorator. Remove the method and let @ApiService define the function, and move its logic into ${functionType.toUpperCase()} function subscribers or a custom route: ${decorator} on the method would replace its body.`,
					);
				}

				throw ErrorException(`Controller "${controllerName}" route "${routeType}" ${purpose} the ${functionType.toUpperCase()} function of service "${serviceName}", but that service has no ${functionType.toUpperCase()} function protected by its built-in decorator. Let @ApiService define it, or decorate a method with ${decorator} or @ApiFunction({ type: EApiFunctionType.${functionType.toUpperCase()} }).`);
			}

			if (functionMode === EApiFunctionTransactionMode.MANDATORY && !isTransactionHeld) {
				throw ErrorException(`Controller "${controllerName}" route "${routeType}" runs in transaction mode ${routeMode}, but the ${functionType.toUpperCase()} function of service "${serviceName}" runs in mode MANDATORY and needs a transaction the route does not hold, so the route would fail ${failure}. Set the route transaction mode to REQUIRED, or the ${functionType.toUpperCase()} function mode to SUPPORTS or REQUIRED.`);
			}

			if (functionMode === EApiFunctionTransactionMode.NONE && isCreate) {
				throw ErrorException(`Controller "${controllerName}" route "${routeType}" runs in transaction mode ${routeMode}, but the ${functionType.toUpperCase()} function of service "${serviceName}" runs in mode NONE and refuses the transaction every generated create holds, so the route would fail ${failure}. Set the ${functionType.toUpperCase()} function mode to SUPPORTS or REQUIRED.`);
			}

			if (functionMode === EApiFunctionTransactionMode.NONE && isTransactionHeld) {
				throw ErrorException(`Controller "${controllerName}" route "${routeType}" runs in transaction mode ${routeMode}, but the ${functionType.toUpperCase()} function of service "${serviceName}" runs in mode NONE and refuses the transaction the route holds, so the route would fail ${failure}. Set the route transaction mode to SUPPORTS, or the ${functionType.toUpperCase()} function mode to SUPPORTS or REQUIRED.`);
			}
		}
	}
}

/**
 * Refuses an enabled generated route that calls a function its service disables.
 * @param {object} service - The `service` of the controller.
 * @param {EApiFunctionType} functionType - Function the route calls.
 * @param {string} controllerName - Controller named in the error.
 * @param {EApiRouteType} routeType - Route named in the error.
 * @param {string} purpose - What the route does through the function.
 * @returns {void}
 * @throws {Error} When `@ApiService` disables the function with `generation.isEnabled: false`.
 */
function ApiControllerAssertRouteFunctionEnabled(service: object, functionType: EApiFunctionType, controllerName: string, routeType: EApiRouteType, purpose: string): void {
	if (ApiControllerGeneratedDisabledFunction.isDisabled(service, functionType)) {
		throw ErrorException(`Controller "${controllerName}" route "${routeType}" ${purpose} the ${functionType.replaceAll(/([A-Z])/g, "_$1").toUpperCase()} function of service "${service.constructor.name}", but @ApiService disables that function with functions.${functionType}.generation.isEnabled: false. Disable the route with routes.${routeType}.generation.isEnabled: false, or enable the function.`);
	}
}
