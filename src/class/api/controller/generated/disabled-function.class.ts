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
		const message: string = this.describe(service, functionType);

		/**
		 * Refuses every call of a function the service does not generate.
		 * @returns {Promise<never>} Always rejects with an error naming the service, the function and the switch that disabled it.
		 */
		const implementation: () => Promise<never> = function (): Promise<never> {
			return Promise.reject(ErrorException(message));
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
	 * Describes a call of a function `@ApiService` disabled, naming the service, the function and the switch that disabled it.
	 * @param {object} service - Service instance.
	 * @param {EApiFunctionType} functionType - Disabled function.
	 * @returns {string} The message a call of the function fails with.
	 */
	public static describe(service: object, functionType: EApiFunctionType): string {
		return `Function "${service.constructor.name}.${functionType}" is disabled: @ApiService sets functions.${functionType}.generation.isEnabled to false, so the service has no ${functionType.replaceAll(/([A-Z])/g, "_$1").toUpperCase()} function to call. Remove that entry to generate the function, or call another service.`;
	}

	/**
	 * Tells whether the function a service holds under a name is one `@ApiService` disabled.
	 * @param {object} service - Service instance.
	 * @param {EApiFunctionType} functionType - Function name.
	 * @returns {boolean} True when the nearest function under that name is a disabled function.
	 */
	public static isDisabled(service: object, functionType: EApiFunctionType): boolean {
		const descriptor: PropertyDescriptor | undefined = ObjectFindPropertyDescriptor(service, functionType);

		return descriptor !== undefined && "value" in descriptor && this.isDisabledImplementation(descriptor.value);
	}

	/**
	 * Tells whether a function is one `@ApiService` defined for a function it disabled.
	 * @param {unknown} implementation - Function to inspect.
	 * @returns {boolean} True when it is a disabled function.
	 */
	public static isDisabledImplementation(implementation: unknown): boolean {
		return typeof implementation === "function" && this.REGISTRY.has(implementation);
	}
}
