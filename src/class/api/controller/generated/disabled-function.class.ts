import type { EApiFunctionType } from "@enum/decorator/api";

import { ErrorException } from "@utility/error/exception.utility";
import { ObjectFindPropertyDescriptor } from "@utility/object-find-property-descriptor.utility";

/**
 * Tracks the service functions `@ApiService` does not generate, so a generated route that calls one is refused at startup.
 * A disabled function is an own instance function that always rejects, so the `ApiServiceBase` stub, which resolves as if it wrote, stays out of reach.
 */
export class ApiControllerGeneratedDisabledFunction {
	private static readonly REGISTRY: WeakSet<object> = new WeakSet<object>();

	/**
	 * Defines the disabled function on a service instance.
	 * @param {object} service - Service instance `@ApiService` builds.
	 * @param {EApiFunctionType} functionType - Function the service does not generate.
	 * @returns {void}
	 */
	public static define(service: object, functionType: EApiFunctionType): void {
		const serviceName: string = service.constructor.name;

		/**
		 * Refuses every call of a function the service does not generate.
		 * @returns {Promise<never>} Always rejects with an error naming the service, the function and the switch that disabled it.
		 */
		const implementation: () => Promise<never> = function (): Promise<never> {
			return Promise.reject(ErrorException(`Function "${serviceName}.${functionType}" is disabled: @ApiService sets functions.${functionType}.generation.isEnabled to false, so the service has no ${functionType.replaceAll(/([A-Z])/g, "_$1").toUpperCase()} function to call. Remove that entry to generate the function, or call another service.`));
		};

		Object.defineProperty(service, functionType, {
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			configurable: true,
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			enumerable: true,
			value: implementation,
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			writable: true,
		});

		this.REGISTRY.add(implementation);
	}

	/**
	 * Tells whether the function a service holds under a name is one `@ApiService` disabled.
	 * @param {object} service - Service instance.
	 * @param {EApiFunctionType} functionType - Function name.
	 * @returns {boolean} True when the nearest function under that name is a disabled function.
	 */
	public static isDisabled(service: object, functionType: EApiFunctionType): boolean {
		const descriptor: PropertyDescriptor | undefined = ObjectFindPropertyDescriptor(service, functionType);

		return descriptor !== undefined && "value" in descriptor && typeof descriptor.value === "function" && this.REGISTRY.has(descriptor.value as object);
	}
}
