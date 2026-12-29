import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiFunctionKeyPageLoaderCountedPage } from "@interface/class/api/function/key-page-loader";
import type { IApiSubscriberFunctionErrorExecutionContext } from "@interface/class/api/subscriber/function/error-execution-context.interface";
import type { IApiSubscriberFunctionExecutionContext } from "@interface/class/api/subscriber/function/execution/context";
import type { IApiSubscriberFunctionExecutionContextData } from "@interface/class/api/subscriber/function/execution/context/data.interface";
import type { IApiFunctionGetListExecutorProperties, IApiFunctionProperties, IApiGetListResponseResult } from "@interface/decorator/api";
import type { TApiAuthorizationScopeWhere } from "@type/class/api/authorization/scope-where.type";
import type { TApiFunctionGetListProperties } from "@type/decorator/api/function";
import type { EntityManager, Repository } from "typeorm";
import type { FindManyOptions } from "typeorm";

import { ApiControllerGeneratedReadScopeStorage } from "@class/api/controller/generated";
import { ApiControllerGeneratedFunctionCapability } from "@class/api/controller/generated/function-capability.class";
import { ApiControllerGeneratedRelationCacheContract } from "@class/api/controller/generated/relation-cache-contract.class";
import { ApiFunctionContextStorage } from "@class/api/function/context-storage.class";
import { ApiFunctionKeyPageLoader } from "@class/api/function/key-page-loader.class";
import { ApiFunctionPrincipalStorage } from "@class/api/function/principal-storage.class";
import { ApiSubscriberExecutor } from "@class/api/subscriber/executor.class";
import { LIST_DTO_CONSTANT } from "@constant/dto";
import { EApiFunctionTransactionMode, EApiFunctionType, EApiSubscriberOnType } from "@enum/decorator/api";
import { EErrorStringAction } from "@enum/utility";
import { HttpException, InternalServerErrorException, NotFoundException } from "@nestjs/common";
import { ApiControllerGetListQueryCompleteOrder } from "@utility/api/controller/get-list/query/complete-order.utility";
import { ApiFunctionExecuteWithTransaction } from "@utility/api/function-transaction.utility";
import { ApiFunctionDeclareEntity } from "@utility/api/function/declare-entity.utility";
import { DatabaseTypeOrmAssertEffectiveWhere } from "@utility/database/typeorm/assert/effective-where.utility";
import { DatabaseTypeOrmIsEntityMetadataNotFound } from "@utility/database/typeorm/is/entity/metadata-not-found.utility";
import { DatabaseTypeOrmIsEntityNotFound } from "@utility/database/typeorm/is/entity/not-found.utility";
import { FormatErrorEvidenceForLog } from "@utility/error/evidence-for-log.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { ErrorString } from "@utility/error/string.utility";
import { LoggerUtility } from "@utility/logger.utility";

/**
 * Creates a decorator that adds entity list retrieval functionality to a service method
 * @template E The entity type
 * @param {IApiFunctionProperties<E>} properties - Configuration properties for the get-list function
 * @returns {(target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor} A decorator function that modifies the target method to handle entity list retrieval
 * @see {@link https://elsikora.com/docs/nestjs-crud-automator/api-reference/decorators/api-function/api-function-get-list | API Reference - ApiFunctionGetList}
 */
export function ApiFunctionGetList<E extends IApiBaseEntity>(properties: IApiFunctionProperties<E>): (target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor {
	const { entity }: IApiFunctionProperties<E> = properties;
	const transactionMode: EApiFunctionTransactionMode = properties.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS;

	return function (target: unknown, propertyKey: string, descriptor: PropertyDescriptor): PropertyDescriptor {
		ApiFunctionDeclareEntity(target, entity);

		descriptor.value = async function (this: { repository: Repository<E> }, getListProperties: TApiFunctionGetListProperties<E>): Promise<IApiGetListResponseResult<E>> {
			const mandatoryWhere: TApiAuthorizationScopeWhere<E> | undefined = ApiControllerGeneratedReadScopeStorage.claim<E>(EApiFunctionType.GET_LIST, getListProperties);

			return await ApiFunctionExecuteWithTransaction({
				callback: async (eventManager: EntityManager | undefined): Promise<IApiGetListResponseResult<E>> => {
					const entityInstance: E = new entity();
					const repository: Repository<E> = eventManager ? eventManager.getRepository<E>(entity) : this.repository;
					let finalProperties: TApiFunctionGetListProperties<E>;

					try {
						const executionContext: IApiSubscriberFunctionExecutionContext<E, TApiFunctionGetListProperties<E>> = {
							DATA: { eventManager, getListProperties, principal: ApiFunctionPrincipalStorage.get(), repository },
							ENTITY: entityInstance,
							FUNCTION_TYPE: EApiFunctionType.GET_LIST,
							result: getListProperties,
						};

						const result: FindManyOptions<E> | undefined = await ApiSubscriberExecutor.executeFunctionBeforeSubscribers(this.constructor as new (...arguments_: Array<unknown>) => unknown, entityInstance, EApiFunctionType.GET_LIST, executionContext);

						if (result) {
							executionContext.result = result;
						}

						if (!repository) {
							throw ErrorException("Repository is not available in this context");
						}

						const subscriberProperties: TApiFunctionGetListProperties<E> = executionContext.result ?? {};
						finalProperties = mandatoryWhere ? ApiControllerGeneratedReadScopeStorage.protect(subscriberProperties, mandatoryWhere) : subscriberProperties;

						if (mandatoryWhere) {
							ApiControllerGeneratedRelationCacheContract.assertSafe(repository, finalProperties);
						}

						// Completed after the subscribers, so they still see whether the request names an order, and one they set ends with the key too.
						if (ApiControllerGeneratedReadScopeStorage.isGeneratedList(getListProperties)) {
							finalProperties = ApiControllerGetListQueryCompleteOrder<E>(repository, finalProperties, ApiFunctionKeyPageLoader.isJoinedRead(repository, finalProperties));
						}
					} catch (caughtError) {
						if (mandatoryWhere || !repository) {
							const errorExecutionContext: IApiSubscriberFunctionErrorExecutionContext<E, IApiSubscriberFunctionExecutionContextData<E>> = {
								DATA: { eventManager, getListProperties, principal: ApiFunctionPrincipalStorage.get(), repository },
								ENTITY: entityInstance,
								FUNCTION_TYPE: EApiFunctionType.GET_LIST,
							};

							await ApiSubscriberExecutor.executeFunctionErrorSubscribers(this.constructor as new (...arguments_: Array<unknown>) => unknown, entityInstance, EApiFunctionType.GET_LIST, EApiSubscriberOnType.BEFORE_ERROR, errorExecutionContext, caughtError as Error);
						}

						throw caughtError;
					}

					return executor<E>({ constructor: this.constructor as new (...arguments_: Array<unknown>) => unknown, entity, input: getListProperties, properties: finalProperties, repository });
				},
				entity,
				functionType: EApiFunctionType.GET_LIST,
				methodName: propertyKey,
				mode: transactionMode,
				onPreflightError: async (eventManager: EntityManager | undefined, error: Error): Promise<void> => {
					const entityInstance: E = new entity();
					const repository: Repository<E> = eventManager ? eventManager.getRepository<E>(entity) : this.repository;

					const errorExecutionContext: IApiSubscriberFunctionErrorExecutionContext<E, IApiSubscriberFunctionExecutionContextData<E>> = {
						DATA: { eventManager, getListProperties, principal: ApiFunctionPrincipalStorage.get(), repository },
						ENTITY: entityInstance,
						FUNCTION_TYPE: EApiFunctionType.GET_LIST,
					};

					await ApiSubscriberExecutor.executeFunctionErrorSubscribers(this.constructor as new (...arguments_: Array<unknown>) => unknown, entityInstance, EApiFunctionType.GET_LIST, EApiSubscriberOnType.BEFORE_ERROR, errorExecutionContext, error);
				},
				repository: this.repository,
				serviceConstructor: this.constructor as new (...arguments_: Array<unknown>) => unknown,
			});
		};

		ApiControllerGeneratedFunctionCapability.mark(descriptor.value, EApiFunctionType.GET_LIST, entity, transactionMode);

		return descriptor;
	};
}

/**
 * Calculates the current page number based on the provided properties.
 * @template E The entity type
 * @param {TApiFunctionGetListProperties<E>} properties - The properties for the get-list function.
 * @param {number} itemsLength - The number of items on the current page.
 * @returns {number} The current page number.
 */
function calculateCurrentPage<E extends IApiBaseEntity>(properties: TApiFunctionGetListProperties<E>, itemsLength: number): number {
	if (itemsLength === 0) {
		return 0;
	}

	if (properties.skip) {
		return Math.ceil(properties.skip / (properties.take ?? 1)) + 1;
	}

	return 1;
}

/**
 * Executes the entity list retrieval operation with error handling
 * @template E The entity type
 * @param {IApiFunctionGetListExecutorProperties<E>} options - Properties required for entity list retrieval
 * @returns {Promise<IApiGetListResponseResult<E>>} The paginated list of entities with count information
 * @throws {InternalServerErrorException} If the list retrieval operation fails
 */
async function executor<E extends IApiBaseEntity>(options: IApiFunctionGetListExecutorProperties<E>): Promise<IApiGetListResponseResult<E>> {
	const { constructor, entity, input, properties, repository }: IApiFunctionGetListExecutorProperties<E> = options;
	const eventManager: EntityManager | undefined = ApiFunctionContextStorage.getEventManager();

	try {
		DatabaseTypeOrmAssertEffectiveWhere(properties.where);
		const { isTotalCountExact, items, totalCount }: IApiFunctionKeyPageLoaderCountedPage<E> = await readPage<E>(repository, properties, ApiControllerGeneratedReadScopeStorage.isGeneratedList(input));

		ApiControllerGeneratedReadScopeStorage.recordTotalExactness(input, isTotalCountExact);

		const result: IApiGetListResponseResult<E> = {
			count: items.length,
			currentPage: calculateCurrentPage<E>(properties, items.length),
			isTotalCountExact,
			items,
			totalCount,
			totalPages: Math.ceil(totalCount / (properties.take ?? 1)),
		};

		const executionContext: IApiSubscriberFunctionExecutionContext<E, IApiGetListResponseResult<E>> = {
			DATA: { eventManager, principal: ApiFunctionPrincipalStorage.get(), properties, repository },
			ENTITY: new entity(),
			FUNCTION_TYPE: EApiFunctionType.GET_LIST,
			result: result,
		};

		const afterResult: IApiGetListResponseResult<E> | undefined = await ApiSubscriberExecutor.executeFunctionSubscribers(constructor, new entity(), EApiFunctionType.GET_LIST, EApiSubscriberOnType.AFTER, executionContext);

		if (afterResult) {
			return afterResult;
		}

		return result;
	} catch (caughtError) {
		const entityInstance: E = new entity();

		const errorExecutionContext: IApiSubscriberFunctionErrorExecutionContext<E, IApiSubscriberFunctionExecutionContextData<E>> = {
			DATA: { eventManager, principal: ApiFunctionPrincipalStorage.get(), properties, repository },
			ENTITY: entityInstance,
			FUNCTION_TYPE: EApiFunctionType.GET_LIST,
		};

		let error: unknown = caughtError;

		if (DatabaseTypeOrmIsEntityNotFound(caughtError)) {
			error = new NotFoundException(ErrorString({ entity, type: EErrorStringAction.NOT_FOUND }), { cause: caughtError });
		}

		if (DatabaseTypeOrmIsEntityMetadataNotFound(caughtError)) {
			error = new InternalServerErrorException(ErrorString({ entity, type: EErrorStringAction.DATABASE_ERROR }), { cause: caughtError });
		}

		if (error instanceof HttpException) {
			await ApiSubscriberExecutor.executeFunctionErrorSubscribers(constructor, entityInstance, EApiFunctionType.GET_LIST, EApiSubscriberOnType.AFTER_ERROR, errorExecutionContext, error);

			throw error;
		}

		LoggerUtility.getLogger("ApiFunctionGetList").verbose(`Error fetching list for entity ${entity.name}: ${FormatErrorEvidenceForLog(error)}`);
		await ApiSubscriberExecutor.executeFunctionErrorSubscribers(constructor, entityInstance, EApiFunctionType.GET_LIST, EApiSubscriberOnType.AFTER_ERROR, errorExecutionContext, error as Error);

		throw new InternalServerErrorException(
			ErrorString({
				entity: entity,
				type: EErrorStringAction.FETCHING_LIST_ERROR,
			}),
			{ cause: caughtError },
		);
	}
}

/**
 * Reads the page and the total count of a list; the count of a generated route stops at the ceiling.
 * @template E The entity type
 * @param {Repository<E>} repository - The repository to read from
 * @param {TApiFunctionGetListProperties<E>} properties - The properties for the get-list function
 * @param {boolean} isGenerated - Whether a generated PAGE route reads the list
 * @returns {Promise<IApiFunctionKeyPageLoaderCountedPage<E>>} The page and its total
 */
async function readPage<E extends IApiBaseEntity>(repository: Repository<E>, properties: TApiFunctionGetListProperties<E>, isGenerated: boolean): Promise<IApiFunctionKeyPageLoaderCountedPage<E>> {
	if (isGenerated) {
		return await ApiFunctionKeyPageLoader.findAndCountUpTo(repository, properties, LIST_DTO_CONSTANT.MAXIMUM_LIST_TOTAL_COUNT);
	}

	const [items, totalCount]: [Array<E>, number] = await ApiFunctionKeyPageLoader.findAndCount(repository, properties);

	return { isTotalCountExact: true, items, totalCount };
}
