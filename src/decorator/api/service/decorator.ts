import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiGetListResponseResult } from "@interface/decorator/api";
import type { TApiFunctionCreateProperties, TApiFunctionDeleteCriteria, TApiFunctionGetListProperties, TApiFunctionGetManyProperties, TApiFunctionGetProperties, TApiFunctionUpdateCriteria, TApiFunctionUpdateProperties } from "@type/decorator/api/function";
import type { TApiServiceProperties } from "@type/decorator/api/service";

import { ApiControllerGeneratedDisabledFunction } from "@class/api/controller/generated/disabled-function.class";
import { ApiControllerGeneratedFunctionCapability } from "@class/api/controller/generated/function-capability.class";
import { ApiServiceBase } from "@class/api/service-base.class";
import { ApiFunction } from "@decorator/api/function";
import { EApiFunctionTransactionMode, EApiFunctionType } from "@enum/decorator/api";
import { ApiFunctionAssertUpdatePersistence } from "@utility/api/function/assert-update-persistence.utility";
import { ErrorException } from "@utility/error/exception.utility";

/**
 * Creates a class decorator that adds CRUD operations to a service class for a specific entity
 * @param {TApiServiceProperties<E>} properties - Configuration properties for the service
 * @returns {ClassDecorator} A class decorator function that extends the target class with CRUD methods
 * @template E - The entity type
 * @see {@link https://elsikora.com/docs/nestjs-crud-automator/api-reference/decorators/api-service/api-service | API Reference - ApiService}
 * @see {@link https://elsikora.com/docs/nestjs-crud-automator/core-concepts/services | Core Concepts - Services}
 */
export function ApiService<E extends IApiBaseEntity>(properties: TApiServiceProperties<E>) {
	const { entity, functions }: TApiServiceProperties<E> = properties;

	for (const functionType of Object.values(EApiFunctionType)) {
		if (functionType !== EApiFunctionType.UPDATE && functions?.[functionType]?.persistenceMode !== undefined) {
			throw ErrorException("Persistence mode is only supported for UPDATE");
		}
	}

	const disabledFunctionTypes: ReadonlySet<EApiFunctionType> = new Set<EApiFunctionType>(Object.values(EApiFunctionType).filter((functionType: EApiFunctionType): boolean => functions?.[functionType]?.generation?.isEnabled === false));

	// eslint-disable-next-line @elsikora/typescript/no-explicit-any
	return function <TFunction extends new (...arguments_: Array<any>) => object>(target: TFunction): TFunction {
		for (const functionType of disabledFunctionTypes) {
			ApiServiceAssertDisabledFunction(target, functionType, functions?.[functionType]);
		}

		// The generated update is built at call time, so a misconfigured PATCH is checked here, when the service class is declared.
		if (!disabledFunctionTypes.has(EApiFunctionType.UPDATE)) {
			ApiFunctionAssertUpdatePersistence(target, EApiFunctionType.UPDATE, functions?.[EApiFunctionType.UPDATE]?.persistenceMode, functions?.[EApiFunctionType.UPDATE]?.transaction?.mode);
		}

		const originalConstructor: TFunction = target;

		// eslint-disable-next-line @elsikora/typescript/no-explicit-any
		const ExtendedClass: { new (...arguments_: Array<any>): object; prototype: object } = class extends originalConstructor {
			// eslint-disable-next-line @elsikora/typescript/no-explicit-any
			constructor(..._arguments: Array<any>) {
				// eslint-disable-next-line @elsikora/typescript/no-unsafe-argument
				super(..._arguments);

				// A disabled function replaces the ApiServiceBase stub, which would resolve as if it wrote.
				for (const functionType of disabledFunctionTypes) {
					if (Object.prototype.hasOwnProperty.call(this, functionType)) {
						throw ErrorException(ApiServiceDescribeDisabledOwnFunction(originalConstructor.name, functionType));
					}

					ApiControllerGeneratedDisabledFunction.define(this, functionType);
				}

				if (!disabledFunctionTypes.has(EApiFunctionType.GET_LIST) && ApiServiceShouldDefineFunction(this, originalConstructor.prototype, EApiFunctionType.GET_LIST)) {
					Object.defineProperty(this, EApiFunctionType.GET_LIST, {
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						configurable: true,
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						enumerable: true,
						value: async function (properties: TApiFunctionGetListProperties<E>): Promise<IApiGetListResponseResult<E>> {
							const apiFunctionDecorator: (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor = ApiFunction({
								entity,
								transaction: functions?.[EApiFunctionType.GET_LIST]?.transaction,
								type: EApiFunctionType.GET_LIST,
							});

							const descriptor: {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: boolean;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: boolean;
								value: () => void;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: boolean;
							} = {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: true,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: true,
								// eslint-disable-next-line @elsikora/sonar/no-nested-functions
								value: () => void 0,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: true,
							};

							const decoratedDescriptor: PropertyDescriptor = apiFunctionDecorator(this, EApiFunctionType.GET_LIST, descriptor);

							return (decoratedDescriptor.value as (this: unknown, properties: TApiFunctionGetListProperties<E>) => Promise<IApiGetListResponseResult<E>>).call(this, properties);
						},
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						writable: true,
					});
					ApiControllerGeneratedFunctionCapability.markOwn(this, EApiFunctionType.GET_LIST, EApiFunctionType.GET_LIST, entity, functions?.[EApiFunctionType.GET_LIST]?.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS);
				}

				if (!disabledFunctionTypes.has(EApiFunctionType.GET) && ApiServiceShouldDefineFunction(this, originalConstructor.prototype, EApiFunctionType.GET)) {
					Object.defineProperty(this, EApiFunctionType.GET, {
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						configurable: true,
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						enumerable: true,
						value: async function (properties: TApiFunctionGetProperties<E>): Promise<E> {
							const apiFunctionDecorator: (_target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor = ApiFunction({
								entity,
								transaction: functions?.[EApiFunctionType.GET]?.transaction,
								type: EApiFunctionType.GET,
							});

							const descriptor: {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: boolean;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: boolean;
								value: () => void;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: boolean;
							} = {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: true,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: true,
								// eslint-disable-next-line @elsikora/sonar/no-nested-functions
								value: () => void 0,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: true,
							};

							const decoratedDescriptor: PropertyDescriptor = apiFunctionDecorator(this, EApiFunctionType.GET, descriptor);

							return (decoratedDescriptor.value as (this: unknown, properties: TApiFunctionGetProperties<E>) => Promise<E>).call(this, properties);
						},
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						writable: true,
					});
					ApiControllerGeneratedFunctionCapability.markOwn(this, EApiFunctionType.GET, EApiFunctionType.GET, entity, functions?.[EApiFunctionType.GET]?.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS);
				}

				if (!disabledFunctionTypes.has(EApiFunctionType.GET_MANY) && ApiServiceShouldDefineFunction(this, originalConstructor.prototype, EApiFunctionType.GET_MANY)) {
					Object.defineProperty(this, EApiFunctionType.GET_MANY, {
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						configurable: true,
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						enumerable: true,
						value: async function (properties: TApiFunctionGetManyProperties<E>): Promise<Array<E>> {
							const apiFunctionDecorator: (_target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor = ApiFunction({
								entity,
								transaction: functions?.[EApiFunctionType.GET_MANY]?.transaction,
								type: EApiFunctionType.GET_MANY,
							});

							const descriptor: {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: boolean;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: boolean;
								value: () => void;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: boolean;
							} = {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: true,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: true,
								// eslint-disable-next-line @elsikora/sonar/no-nested-functions
								value: () => void 0,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: true,
							};

							const decoratedDescriptor: PropertyDescriptor = apiFunctionDecorator(this, EApiFunctionType.GET_MANY, descriptor);

							return (decoratedDescriptor.value as (this: unknown, properties: TApiFunctionGetManyProperties<E>) => Promise<Array<E>>).call(this, properties);
						},
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						writable: true,
					});
					ApiControllerGeneratedFunctionCapability.markOwn(this, EApiFunctionType.GET_MANY, EApiFunctionType.GET_MANY, entity, functions?.[EApiFunctionType.GET_MANY]?.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS);
				}

				if (!disabledFunctionTypes.has(EApiFunctionType.CREATE) && ApiServiceShouldDefineFunction(this, originalConstructor.prototype, EApiFunctionType.CREATE)) {
					Object.defineProperty(this, EApiFunctionType.CREATE, {
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						configurable: true,
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						enumerable: true,
						value: async function (properties: TApiFunctionCreateProperties<E>): Promise<E> {
							const apiFunctionDecorator: (_target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor = ApiFunction({
								entity,
								transaction: functions?.[EApiFunctionType.CREATE]?.transaction,
								type: EApiFunctionType.CREATE,
							});

							const descriptor: {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: boolean;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: boolean;
								value: () => void;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: boolean;
							} = {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: true,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: true,
								// eslint-disable-next-line @elsikora/sonar/no-nested-functions
								value: () => void 0,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: true,
							};

							const decoratedDescriptor: PropertyDescriptor = apiFunctionDecorator(this, EApiFunctionType.CREATE, descriptor);

							return (decoratedDescriptor.value as (this: unknown, properties: TApiFunctionCreateProperties<E>) => Promise<E>).call(this, properties);
						},
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						writable: true,
					});
					ApiControllerGeneratedFunctionCapability.markOwn(this, EApiFunctionType.CREATE, EApiFunctionType.CREATE, entity, functions?.[EApiFunctionType.CREATE]?.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS);
				}

				if (!disabledFunctionTypes.has(EApiFunctionType.UPDATE) && ApiServiceShouldDefineFunction(this, originalConstructor.prototype, EApiFunctionType.UPDATE)) {
					Object.defineProperty(this, EApiFunctionType.UPDATE, {
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						configurable: true,
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						enumerable: true,
						value: async function (criteria: TApiFunctionUpdateCriteria<E>, properties: TApiFunctionUpdateProperties<E>): Promise<E> {
							const apiFunctionDecorator: (_target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor = ApiFunction({
								entity,
								persistenceMode: functions?.[EApiFunctionType.UPDATE]?.persistenceMode,
								transaction: functions?.[EApiFunctionType.UPDATE]?.transaction,
								type: EApiFunctionType.UPDATE,
							});

							const descriptor: {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: boolean;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: boolean;
								value: () => void;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: boolean;
							} = {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: true,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: true,
								// eslint-disable-next-line @elsikora/sonar/no-nested-functions
								value: () => void 0,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: true,
							};

							const decoratedDescriptor: PropertyDescriptor = apiFunctionDecorator(this, EApiFunctionType.UPDATE, descriptor);

							return (decoratedDescriptor.value as (this: unknown, criteria: TApiFunctionUpdateCriteria<E>, properties: TApiFunctionUpdateProperties<E>) => Promise<E>).call(this, criteria, properties);
						},
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						writable: true,
					});
					ApiControllerGeneratedFunctionCapability.markOwn(this, EApiFunctionType.UPDATE, EApiFunctionType.UPDATE, entity, functions?.[EApiFunctionType.UPDATE]?.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS);
				}

				if (!disabledFunctionTypes.has(EApiFunctionType.DELETE) && ApiServiceShouldDefineFunction(this, originalConstructor.prototype, EApiFunctionType.DELETE)) {
					Object.defineProperty(this, EApiFunctionType.DELETE, {
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						configurable: true,
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						enumerable: true,
						value: async function (criteria: TApiFunctionDeleteCriteria<E>): Promise<void> {
							const apiFunctionDecorator: (_target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor = ApiFunction({
								entity,
								transaction: functions?.[EApiFunctionType.DELETE]?.transaction,
								type: EApiFunctionType.DELETE,
							});

							const descriptor: {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: boolean;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: boolean;
								value: () => void;
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: boolean;
							} = {
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								configurable: true,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								enumerable: true,
								// eslint-disable-next-line @elsikora/sonar/no-nested-functions
								value: () => void 0,
								// eslint-disable-next-line @elsikora/typescript/naming-convention
								writable: true,
							};

							const decoratedDescriptor: PropertyDescriptor = apiFunctionDecorator(this, EApiFunctionType.DELETE, descriptor);

							await (decoratedDescriptor.value as (this: unknown, criteria: TApiFunctionDeleteCriteria<E>) => Promise<unknown>).call(this, criteria);
						},
						// eslint-disable-next-line @elsikora/typescript/naming-convention
						writable: true,
					});
					ApiControllerGeneratedFunctionCapability.markOwn(this, EApiFunctionType.DELETE, EApiFunctionType.DELETE, entity, functions?.[EApiFunctionType.DELETE]?.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS);
				}
			}
		};

		Object.setPrototypeOf(ExtendedClass, originalConstructor);

		// The wrapper keeps the name of the service, so errors and Nest name the class the application declared.
		Object.defineProperty(ExtendedClass, "name", { value: originalConstructor.name });

		return ExtendedClass as TFunction;
	};
}

/**
 * Refuses, when the service class is declared, a disabled function entry that also configures the function or names a method the class declares.
 * @param {{ name: string; prototype: unknown }} target - Service class.
 * @param {string} target.name - Service class name.
 * @param {unknown} target.prototype - Service prototype.
 * @param {EApiFunctionType} functionType - Disabled function.
 * @param {unknown} entry - Entry of that function in the `functions` map.
 * @returns {void}
 * @throws {Error} When the entry sets a transaction or a persistence mode, or the class declares its own method of that name.
 */
function ApiServiceAssertDisabledFunction(target: { name: string; prototype: unknown }, functionType: EApiFunctionType, entry: unknown): void {
	const record: Record<string, unknown> = entry as Record<string, unknown>;

	if (record.transaction !== undefined || record.persistenceMode !== undefined) {
		throw ErrorException(`Service "${target.name}" disables its ${functionType.replaceAll(/([A-Z])/g, "_$1").toUpperCase()} function with functions.${functionType}.generation.isEnabled: false, so that entry takes no transaction or persistenceMode. Remove them, or enable the function.`);
	}

	if (ApiServiceHasOwnMethod(target.prototype, functionType)) {
		throw ErrorException(ApiServiceDescribeDisabledOwnFunction(target.name, functionType));
	}
}

/**
 * Describes a service that disables a function and also declares its own function of that name.
 * @param {string} serviceName - Service class name.
 * @param {EApiFunctionType} functionType - Disabled function.
 * @returns {string} Error message.
 */
function ApiServiceDescribeDisabledOwnFunction(serviceName: string, functionType: EApiFunctionType): string {
	return `Service "${serviceName}" declares its own ${functionType} method and also disables the ${functionType.replaceAll(/([A-Z])/g, "_$1").toUpperCase()} function with functions.${functionType}.generation.isEnabled: false. Remove the method, or remove that entry: @ApiService neither generates nor replaces a function the class declares.`;
}

/**
 * Checks whether a service class declares a method of a generated function's name, the ApiServiceBase stub aside.
 * @param {unknown} prototype - Original service prototype.
 * @param {EApiFunctionType} functionName - Generated function name.
 * @returns {boolean} True when the class or a parent other than ApiServiceBase declares the method.
 */
function ApiServiceHasOwnMethod(prototype: unknown, functionName: EApiFunctionType): boolean {
	let currentPrototype: null | object = typeof prototype === "object" && prototype !== null ? prototype : null;

	while (currentPrototype && currentPrototype !== Object.prototype) {
		if (Object.prototype.hasOwnProperty.call(currentPrototype, functionName)) {
			return currentPrototype !== ApiServiceBase.prototype;
		}

		currentPrototype = Object.getPrototypeOf(currentPrototype) as null | object;
	}

	return false;
}

/**
 * Checks whether ApiService should define a generated function on the instance.
 * @param {unknown} instance - Service instance after constructor field initializers ran.
 * @param {unknown} prototype - Original service prototype.
 * @param {EApiFunctionType} functionName - Generated function name.
 * @returns {boolean} True when no direct implementation exists.
 */
function ApiServiceShouldDefineFunction(instance: unknown, prototype: unknown, functionName: EApiFunctionType): boolean {
	if (Object.prototype.hasOwnProperty.call(instance, functionName)) {
		return false;
	}

	return !ApiServiceHasOwnMethod(prototype, functionName);
}
