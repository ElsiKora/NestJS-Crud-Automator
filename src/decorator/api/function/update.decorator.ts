import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiSubscriberFunctionErrorExecutionContext } from "@interface/class/api/subscriber/function/error-execution-context.interface";
import type { IApiSubscriberFunctionExecutionContext } from "@interface/class/api/subscriber/function/execution/context";
import type { IApiSubscriberFunctionExecutionContextData } from "@interface/class/api/subscriber/function/execution/context/data.interface";
import type { IApiFunctionUpdateExecutorProperties, IApiFunctionUpdateProperties } from "@interface/decorator/api/function";
import type { TApiAuthorizationScopeWhere } from "@type/class/api/authorization/scope-where.type";
import type { TApiSubscriberFunctionBeforeUpdateContext } from "@type/class/api/subscriber/function/before/update-context.type";
import type { TApiFunctionGetProperties, TApiFunctionUpdateCriteria, TApiFunctionUpdateProperties } from "@type/decorator/api/function";
import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { DeepPartial, EntityManager, EntityMetadata, FindOptionsWhere, ObjectLiteral, QueryDeepPartialEntity, RelationMetadata, Repository, UpdateResult } from "typeorm";

import { isDeepStrictEqual, types as utilityTypes } from "node:util";

import { ApiControllerGeneratedFunctionCapability } from "@class/api/controller/generated/function-capability.class";
import { ApiControllerGeneratedReadScopeStorage } from "@class/api/controller/generated/read-scope-storage.class";
import { ApiControllerGeneratedScopeWhereContract } from "@class/api/controller/generated/scope-where-contract.class";
import { ApiControllerGeneratedSecuritySnapshot } from "@class/api/controller/generated/security-snapshot.class";
import { ApiControllerGeneratedWrittenPropertiesStorage } from "@class/api/controller/generated/written-properties-storage.class";
import { ApiFunctionContextStorage } from "@class/api/function/context-storage.class";
import { ApiFunctionKeyPageLoader } from "@class/api/function/key-page-loader.class";
import { ApiFunctionPrincipalStorage } from "@class/api/function/principal-storage.class";
import { ApiFunctionWriteCondition } from "@class/api/function/write-condition.class";
import { ApiSubscriberExecutor } from "@class/api/subscriber/executor.class";
import { ApiFunctionGet } from "@decorator/api/function/get/decorator";
import { EApiFunctionTransactionMode, EApiFunctionType, EApiSubscriberOnType } from "@enum/decorator/api";
import { EApiFunctionUpdatePersistenceMode } from "@enum/decorator/api/function/update-persistence-mode.enum";
import { EErrorStringAction } from "@enum/utility";
import { BadRequestException, HttpException, InternalServerErrorException, NotFoundException } from "@nestjs/common";
import { ApiControllerParametersIsDecimalColumn, ApiControllerParametersIsIntegerColumn } from "@utility/api/controller/parameters/column/numeric-type.utility";
import { ApiFunctionExecuteWithTransaction } from "@utility/api/function-transaction.utility";
import { ApiFunctionAssertUpdatePersistence } from "@utility/api/function/assert-update-persistence.utility";
import { ApiFunctionDeclareEntity } from "@utility/api/function/declare-entity.utility";
import { AuthorizationScopeMergeWhere } from "@utility/authorization/scope-merge-where.utility";
import { DatabaseTypeOrmAssertRequiredWhere } from "@utility/database/typeorm/assert/required-where.utility";
import { DatabaseTypeOrmIsEntityMetadataNotFound } from "@utility/database/typeorm/is/entity/metadata-not-found.utility";
import { DatabaseTypeOrmIsEntityNotFound } from "@utility/database/typeorm/is/entity/not-found.utility";
import { DatabaseTypeOrmIsForeignKeyViolation } from "@utility/database/typeorm/is/foreign-key-violation.utility";
import { DatabaseTypeOrmIsUniqueViolation } from "@utility/database/typeorm/is/unique-violation.utility";
import { DatabaseTypeOrmLockRow } from "@utility/database/typeorm/lock-row.utility";
import { DatabaseTypeOrmIsSoftDeleted } from "@utility/database/typeorm/soft-deleted.utility";
import { ErrorDuplicateKeyException } from "@utility/error/duplicate-key-exception.utility";
import { FormatErrorEvidenceForLog } from "@utility/error/evidence-for-log.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { ErrorForeignKeyException } from "@utility/error/foreign-key-exception.utility";
import { ErrorString } from "@utility/error/string.utility";
import { LoggerUtility } from "@utility/logger.utility";
import { InstanceChecker, IsNull } from "typeorm";

const PATCH_RELATION_COMPOSITE_CLEAR_REJECTION_REASON: string = "a relation over several join columns cannot be cleared by PATCH";
// Numeric text a database reads as the integer or decimal it spells, signed or padded with zeros.
const PATCH_INTEGER_KEY_PATTERN: RegExp = /^[+-]?\d+$/u;
const PATCH_DECIMAL_KEY_PATTERN: RegExp = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;
// The find options that load relations or order rows through them. PATCH's own read finds one row by its key, so it leaves them out, and the reread after the write keeps them.
const PATCH_KEY_READ_OMITTED_OPTIONS: ReadonlySet<string> = new Set<string>(["join", "loadRelationIds", "order", "relationLoadStrategy", "relations"]);
const PATCH_COLUMN_REJECTION_REASON: string = "PATCH can write only selected writable physical columns";
const PATCH_RELATION_CONFLICT_REJECTION_REASON: string = "relation must name the same value as the entity's own column";

/**
 * Creates a decorator that adds entity update functionality to a service method
 * @template E The entity type
 * @param {IApiFunctionUpdateProperties<E>} properties - Configuration properties for the update function
 * @returns {(target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor} A decorator function that modifies the target method to handle entity updates
 * @see {@link https://elsikora.com/docs/nestjs-crud-automator/api-reference/decorators/api-function/api-function-update | API Reference - ApiFunctionUpdate}
 */
export function ApiFunctionUpdate<E extends IApiBaseEntity>(properties: IApiFunctionUpdateProperties<E>): (target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor {
	const { entity }: IApiFunctionUpdateProperties<E> = properties;
	const persistenceMode: EApiFunctionUpdatePersistenceMode = properties.persistenceMode ?? EApiFunctionUpdatePersistenceMode.SAVE;
	const transactionMode: EApiFunctionTransactionMode = properties.transaction?.mode ?? EApiFunctionTransactionMode.SUPPORTS;
	const getDecorator: (target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor = ApiFunctionGet<E>({ entity, transaction: properties.transaction });
	let getFunction: ((this: { repository: Repository<E> }, properties: TApiFunctionGetProperties<E>) => Promise<E>) | undefined;

	return function (target: unknown, propertyKey: string, descriptor: PropertyDescriptor): PropertyDescriptor {
		ApiFunctionDeclareEntity(target, entity);

		// A misconfigured PATCH fails when the service is declared, so the application does not start instead of refusing every update.
		ApiFunctionAssertUpdatePersistence(target, propertyKey, persistenceMode, transactionMode);

		descriptor.value = async function (this: { repository: Repository<E> }, criteria: TApiFunctionUpdateCriteria<E>, updateProperties: TApiFunctionUpdateProperties<E>): Promise<E> {
			const mandatoryWhere: TApiAuthorizationScopeWhere<E> | undefined = ApiControllerGeneratedReadScopeStorage.claim(EApiFunctionType.UPDATE, criteria);
			const recordWrittenProperties: ((written?: object) => void) | undefined = ApiControllerGeneratedWrittenPropertiesStorage.claim(updateProperties, entity);
			const normalizedUpdateProperties: TApiFunctionUpdateProperties<E> = normalizeUpdateProperties(updateProperties);
			// PATCH refuses criteria and a patch that are no plain data without reading them, so its error subscribers receive them only as plain data: a proxy or a getter there would run, or throw when revoked, and replace the refusal.
			const errorCriteria: TApiFunctionUpdateCriteria<E> | undefined = persistenceMode === EApiFunctionUpdatePersistenceMode.PATCH ? readPatchErrorCriteria(criteria) : criteria;
			const errorProperties: TApiFunctionUpdateProperties<E> | undefined = persistenceMode === EApiFunctionUpdatePersistenceMode.PATCH ? readPatchErrorProperties(normalizedUpdateProperties) : normalizedUpdateProperties;

			return await ApiFunctionExecuteWithTransaction({
				callback: async (eventManager: EntityManager | undefined): Promise<E> => {
					const entityInstance: E = new entity();
					const repository: Repository<E> = eventManager ? eventManager.getRepository<E>(entity) : this.repository;

					const isRepositoryMissing: boolean = !repository;

					if (isRepositoryMissing) {
						const errorExecutionContext: IApiSubscriberFunctionErrorExecutionContext<E, IApiSubscriberFunctionExecutionContextData<E>> = {
							DATA: { criteria: errorCriteria, eventManager, principal: ApiFunctionPrincipalStorage.get(), repository },
							ENTITY: entityInstance,
							FUNCTION_TYPE: EApiFunctionType.UPDATE,
						};

						await ApiSubscriberExecutor.executeFunctionErrorSubscribers(this.constructor as new (...arguments_: Array<unknown>) => unknown, entityInstance, EApiFunctionType.UPDATE, EApiSubscriberOnType.BEFORE_ERROR, errorExecutionContext, ErrorException("Repository is not available in this context"));

						throw ErrorException("Repository is not available in this context");
					}

					if (!getFunction) {
						const getDescriptor: TypedPropertyDescriptor<(this: { repository: Repository<E> }, properties: TApiFunctionGetProperties<E>) => Promise<E>> = {};
						getDecorator(this, "get", getDescriptor);

						if (getDescriptor.value) {
							getFunction = getDescriptor.value;
						} else {
							throw ErrorException("Get function is not properly decorated");
						}
					}

					let existingEntity: E;
					let patch: IApiFunctionUpdateExecutorProperties<E>["patch"];
					let protectedCriteria: TApiFunctionUpdateCriteria<E> = criteria;
					let protectedWhere: TApiAuthorizationScopeWhere<E> | undefined = mandatoryWhere;
					let identity: TApiFunctionUpdateCriteria<E> | undefined;
					let isMatchingNothing: boolean = false;

					try {
						if (persistenceMode === EApiFunctionUpdatePersistenceMode.PATCH) {
							assertPatchCriteria(criteria, "criteria");
							protectedCriteria = ApiControllerGeneratedSecuritySnapshot.detach(criteria);
							isMatchingNothing = isPatchCriteriaMatchingNothing(repository, protectedCriteria);

							if (!isMatchingNothing) identity = readPatchIdentity(repository, protectedCriteria);
							protectedWhere = ApiControllerGeneratedScopeWhereContract.merge(protectedCriteria, ApiControllerGeneratedSecuritySnapshot.detach(mandatoryWhere));
						}
					} catch (caughtError) {
						await ApiSubscriberExecutor.executeFunctionErrorSubscribers(
							this.constructor as new (...arguments_: Array<unknown>) => unknown,
							entityInstance,
							EApiFunctionType.UPDATE,
							EApiSubscriberOnType.BEFORE_ERROR,
							{
								DATA: { criteria: errorCriteria, eventManager, principal: ApiFunctionPrincipalStorage.get(), repository },
								ENTITY: entityInstance,
								FUNCTION_TYPE: EApiFunctionType.UPDATE,
							},
							caughtError as Error,
						);

						throw caughtError;
					}

					try {
						// Criteria that address no row answer the not found of a row outside the scope, as SAVE and GET do, without a read.
						if (isMatchingNothing) throw new NotFoundException(ErrorString({ entity, type: EErrorStringAction.NOT_FOUND }));
						const captures: Array<NonNullable<IApiFunctionUpdateExecutorProperties<E>["patch"]>> = [];
						existingEntity = await executeProtectedGet(this, getFunction, protectedCriteria, protectedWhere, identity ? createPatchReadCapture(repository, identity, captures) : undefined);
						patch = captures[0];

						if (identity && !patch) throw ErrorException("PATCH read properties were not captured");

						// Only the shape is checked before the BEFORE subscribers: they may take out a member that is no column, so the columns are judged on the patch they return.
						if (patch) assertPatchRecord(normalizedUpdateProperties);
					} catch (caughtError) {
						const errorExecutionContext: IApiSubscriberFunctionErrorExecutionContext<E, IApiSubscriberFunctionExecutionContextData<E>> = {
							DATA: { criteria: errorCriteria, eventManager, principal: ApiFunctionPrincipalStorage.get(), properties: errorProperties, repository },
							ENTITY: entityInstance,
							FUNCTION_TYPE: EApiFunctionType.UPDATE,
						};

						await ApiSubscriberExecutor.executeFunctionErrorSubscribers(this.constructor as new (...arguments_: Array<unknown>) => unknown, entityInstance, EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR, errorExecutionContext, caughtError as Error);

						throw caughtError;
					}

					const currentEntity: Readonly<E> = Object.freeze({ ...existingEntity });
					const writeCondition: ApiFunctionWriteCondition<E> = new ApiFunctionWriteCondition<E>(`${this.constructor.name}.${propertyKey}`, eventManager !== undefined);

					const executionContext: TApiSubscriberFunctionBeforeUpdateContext<E> = {
						DATA: { addCondition: writeCondition.add.bind(writeCondition), criteria, currentEntity, eventManager, principal: ApiFunctionPrincipalStorage.get(), repository },
						ENTITY: entityInstance,
						FUNCTION_TYPE: EApiFunctionType.UPDATE,
						result: normalizedUpdateProperties,
					};

					let result: TApiFunctionUpdateProperties<E> | undefined;

					try {
						result = await ApiSubscriberExecutor.executeFunctionBeforeSubscribers(this.constructor as new (...arguments_: Array<unknown>) => unknown, entityInstance, EApiFunctionType.UPDATE, executionContext);
					} finally {
						writeCondition.close();
					}

					if (result) {
						executionContext.result = result;
					}

					const executorProperties: TApiFunctionUpdateProperties<E> = normalizeUpdateProperties(executionContext.result ?? ({} as unknown as TApiFunctionUpdateProperties<E>));

					return await executor<E>({ constructor: this.constructor as new (...arguments_: Array<unknown>) => unknown, criteria, entity, existingEntity, patch, properties: executorProperties, recordWrittenProperties, repository, writeCondition, writeScope: ApiControllerGeneratedScopeWhereContract.merge(protectedCriteria, protectedWhere) });
				},
				entity,
				functionType: EApiFunctionType.UPDATE,
				methodName: propertyKey,
				mode: transactionMode,
				onPreflightError: async (eventManager: EntityManager | undefined, error: Error): Promise<void> => {
					const entityInstance: E = new entity();
					const repository: Repository<E> = eventManager ? eventManager.getRepository<E>(entity) : this.repository;

					const errorExecutionContext: IApiSubscriberFunctionErrorExecutionContext<E, IApiSubscriberFunctionExecutionContextData<E>> = {
						DATA: { criteria: errorCriteria, eventManager, principal: ApiFunctionPrincipalStorage.get(), repository },
						ENTITY: entityInstance,
						FUNCTION_TYPE: EApiFunctionType.UPDATE,
					};

					await ApiSubscriberExecutor.executeFunctionErrorSubscribers(this.constructor as new (...arguments_: Array<unknown>) => unknown, entityInstance, EApiFunctionType.UPDATE, EApiSubscriberOnType.BEFORE_ERROR, errorExecutionContext, error);
				},
				repository: this.repository,
				serviceConstructor: this.constructor as new (...arguments_: Array<unknown>) => unknown,
			});
		};

		ApiControllerGeneratedFunctionCapability.mark(descriptor.value, EApiFunctionType.UPDATE, entity, transactionMode);

		return descriptor;
	};
}

/**
 * Rejects criteria or read options of a PATCH that are no plain data. They come from the service caller or a GET subscriber, never from a client, so the error is for the developer.
 * @param {unknown} value - Criteria, a WHERE or the effective GET options.
 * @param {string} label - What the value is, for the message.
 * @throws {Error} When the value holds a proxy, an accessor, a symbol key, a non-enumerable property or a container other than a plain object, an array, a date, binary data or a native WHERE operator.
 */
function assertPatchCriteria(value: unknown, label: string): void {
	const failure: string | undefined = readPatchDataFailure(value, true);

	if (failure) throw ErrorException(`PATCH ${label} must be plain data, but hold ${failure}`);
}

/**
 * Checks the shape of a PATCH: a data record whose members are enumerable own data properties with string keys, holding plain data at every depth, with no accessor, function, proxy or container other than a plain object, an array, a date or binary data.
 * It judges no member as a column, so a member a BEFORE subscriber takes out passes; the columns are judged once, on the patch the BEFORE subscribers return.
 * @param {unknown} properties - Caller or subscriber patch.
 * @throws {BadRequestException} `PARAMETERS_NOT_VALID` when the patch is no data record, or a member breaks the shape at any depth: a symbol key, an accessor, a non-enumerable property, a function, a proxy or another container; the verbose log names the member and the rule.
 */
function assertPatchRecord(properties: unknown): void {
	const failure: [string, string] | undefined = readPatchRecordFailure(properties);

	if (failure) throw createPatchParameterException(...failure);
}

/**
 * Builds the codes-only refusal of a patch field, with the rule it broke in the verbose log.
 * @param {string} propertyName - Field of the patch.
 * @param {string} reason - Rule the field broke.
 * @returns {BadRequestException} The refusal.
 */
function createPatchParameterException(propertyName: string, reason: string): BadRequestException {
	LoggerUtility.getLogger("ApiFunctionUpdate").verbose(`PATCH field refused: propertyName=${propertyName} reason=${reason}`);

	return new BadRequestException("PARAMETERS_NOT_VALID");
}

/**
 * Captures the one protected GET selection used by a PATCH executor, and answers the options PATCH's own read of the row runs with: the effective ones without a relation load and without an order.
 * The read only finds one row by its key and reads its columns, so it loads no eager relation, no requested relation, no relation id and no join, and orders nothing; the reread after the write keeps the captured options, relation loads and order included.
 * A read scope that addresses no row, such as a GET subscriber's `In([])` or another key ANDed with the route's, names no identity: the read finds no row and the GET answers its `404`, as under SAVE.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native metadata owner.
 * @param {TApiFunctionUpdateCriteria<E>} identity - Immutable original primary tuple.
 * @param {Array<NonNullable<IApiFunctionUpdateExecutorProperties<E>["patch"]>>} captures - This invocation's private capture slot.
 * @returns {(properties: TApiFunctionGetProperties<E>) => TApiFunctionGetProperties<E>} Once-only effective read observer.
 */
function createPatchReadCapture<E extends IApiBaseEntity>(repository: Repository<E>, identity: TApiFunctionUpdateCriteria<E>, captures: Array<NonNullable<IApiFunctionUpdateExecutorProperties<E>["patch"]>>): (properties: TApiFunctionGetProperties<E>) => TApiFunctionGetProperties<E> {
	return (properties: TApiFunctionGetProperties<E>): TApiFunctionGetProperties<E> => {
		if (captures.length > 0) throw ErrorException("PATCH read properties must be captured exactly once");
		const selectedColumns: ReadonlySet<string> = readPatchSelectedColumns(repository, properties);

		if (!isPatchCriteriaMatchingNothing(repository, properties.where) && !isPatchIdentityEqual(repository, readPatchIdentity(repository, properties.where), identity)) throw ErrorException("PATCH read scope changed its primary identity: a GET subscriber must keep the key of the row the update addresses");
		captures.push({ identity, readProperties: ApiControllerGeneratedSecuritySnapshot.detach(properties), selectedColumns });
		const flatEntries: Array<[string, unknown]> = Object.entries(properties).filter(([key]: [string, unknown]): boolean => !PATCH_KEY_READ_OMITTED_OPTIONS.has(key));

		// eslint-disable-next-line @elsikora/typescript/naming-convention -- TypeORM owns this fixed FindOneOptions field.
		return { ...(Object.fromEntries(flatEntries) as TApiFunctionGetProperties<E>), loadEagerRelations: false };
	};
}

/**
 * Loads the generated update target through the protected decorated GET lifecycle.
 * @template E The entity type
 * @param {object} service - Service that owns the decorated GET implementation
 * @param {Repository<E>} service.repository - Entity repository
 * @param {(properties: TApiFunctionGetProperties<E>) => Promise<E>} getFunction - Decorated GET implementation
 * @param {TApiFunctionUpdateCriteria<E>} criteria - Update criteria passed to the generated service function
 * @param {TApiAuthorizationScopeWhere<E>} [mandatoryWhere] - Generated route scope that the internal GET must preserve
 * @param {(properties: TApiFunctionGetProperties<E>) => TApiFunctionGetProperties<E>} [capture] - PATCH-only capture of the effective protected read, which answers the options the read runs with
 * @returns {Promise<E>} The entity loaded within the generated route scope
 */
async function executeProtectedGet<E extends IApiBaseEntity>(service: { repository: Repository<E> }, getFunction: (this: { repository: Repository<E> }, properties: TApiFunctionGetProperties<E>) => Promise<E>, criteria: TApiFunctionUpdateCriteria<E>, mandatoryWhere?: TApiAuthorizationScopeWhere<E>, capture?: (properties: TApiFunctionGetProperties<E>) => TApiFunctionGetProperties<E>): Promise<E> {
	const getProperties: TApiFunctionGetProperties<E> = { where: criteria };

	return mandatoryWhere ? await ApiControllerGeneratedReadScopeStorage.runWriteHydration(getProperties, mandatoryWhere, async (): Promise<E> => await Reflect.apply(getFunction, service, [getProperties]), capture) : await Reflect.apply(getFunction, service, [getProperties]);
}

/**
 * Executes the entity update operation with error handling
 * @template E The entity type
 * @param {IApiFunctionUpdateExecutorProperties<E>} options - Properties required for entity update
 * @returns {Promise<E>} The updated entity instance
 * @throws {InternalServerErrorException} If the update operation fails
 */
async function executor<E extends IApiBaseEntity>(options: IApiFunctionUpdateExecutorProperties<E>): Promise<E> {
	const { constructor, criteria, entity, existingEntity, patch, properties, recordWrittenProperties, repository, writeCondition, writeScope }: IApiFunctionUpdateExecutorProperties<E> = options;
	const eventManager: EntityManager | undefined = ApiFunctionContextStorage.getEventManager();

	try {
		let result: E;

		if (patch) {
			const values: TApiFunctionUpdateProperties<E> = readPatchValues(repository, patch.selectedColumns, properties);
			let where: TApiAuthorizationScopeWhere<E> = ApiControllerGeneratedScopeWhereContract.merge(patch.readProperties.where, AuthorizationScopeMergeWhere(undefined, patch.identity));

			if (patch.readProperties.withDeleted !== true && repository.metadata.deleteDateColumn) {
				where = AuthorizationScopeMergeWhere(where, { [repository.metadata.deleteDateColumn.propertyName]: IsNull() } as TApiFunctionUpdateCriteria<E>);
			}

			// The conditions BEFORE subscribers added narrow the UPDATE and the reread of an empty patch alike, so a row they exclude is not found.
			where = writeCondition.apply(where);
			DatabaseTypeOrmAssertRequiredWhere(where);
			const hasValues: boolean = Object.keys(values).length > 0;

			if (hasValues) {
				const writeWhere: Array<FindOptionsWhere<E>> | FindOptionsWhere<E> = await lockPatchRelationScope(repository, patch.readProperties, where);

				// A generated route names a refused body property only when the value it sent is the value this statement writes, so only a failure of the statement itself carries these properties.
				recordWrittenProperties?.(properties);

				const updateResult: UpdateResult = await repository
					.createQueryBuilder()
					.update()
					.set(values as QueryDeepPartialEntity<E>)
					.where(writeWhere)
					.execute();
				recordWrittenProperties?.();

				if (updateResult.affected === 0) throw new NotFoundException(ErrorString({ entity, type: EErrorStringAction.NOT_FOUND }));

				if (updateResult.affected !== 1) throw ErrorException("PATCH must affect exactly one row");
			}

			// The reread answers the row as the effective GET options load it, eager and requested relations included, as GET reads it.
			const reloadProperties: TApiFunctionGetProperties<E> = {
				...patch.readProperties,
				// eslint-disable-next-line @elsikora/typescript/naming-convention -- TypeORM owns this fixed FindOneOptions field.
				cache: false,
				where: hasValues ? patch.identity : where,
			};
			DatabaseTypeOrmAssertRequiredWhere(reloadProperties.where);
			const reloaded: E | null = await ApiFunctionKeyPageLoader.findOne(repository, reloadProperties);

			if (!reloaded) throw new NotFoundException(ErrorString({ entity, type: EErrorStringAction.NOT_FOUND }));
			result = reloaded;
		} else {
			const ownedRelations: ReadonlyArray<RelationMetadata> = readOwnedToOneRelations(repository);
			const updatedProperties: Partial<E> = {};
			const typedEntries: Array<[keyof E, E[keyof E]]> = Object.entries(properties) as Array<[keyof E, E[keyof E]]>;

			for (const [key, value] of typedEntries) {
				// A relation the read did not load, compiled without its class field, is still one the save can write.
				if (key in existingEntity || ownedRelations.some((relation: RelationMetadata): boolean => relation.propertyPath === String(key))) {
					updatedProperties[key] = value;
				}
			}

			const mergedEntity: DeepPartial<E> = { ...existingEntity, ...updatedProperties };
			const leavingRelations: ReadonlyArray<RelationMetadata> = readLoadableRelations(repository).filter((relation: RelationMetadata): boolean => isLoadedRelationLeavingSave(relation, mergedEntity, existingEntity, updatedProperties));

			for (const relation of leavingRelations) {
				removeRelationFromSave(relation, mergedEntity);
			}

			// SAVE writes by the key, so the conditions BEFORE subscribers added are checked on the locked row right before the write; without one no read is added.
			if (writeCondition.hasConditions) await lockSaveWriteCondition(repository, writeCondition, writeScope, existingEntity);

			// A generated route names a refused body property only when the value it sent is the value this save writes, so only a failure of the save itself carries these properties.
			recordWrittenProperties?.(properties);
			result = await repository.save(mergedEntity);
			recordWrittenProperties?.();

			for (const relation of leavingRelations) {
				relation.setEntityValue(result, isRelationKeyMoved(relation, existingEntity, updatedProperties) ? readRelationReference(relation, result, existingEntity) : relation.getEntityValue(existingEntity));
			}
		}

		const executionContext: IApiSubscriberFunctionExecutionContext<E, E> = {
			DATA: { criteria, eventManager, principal: ApiFunctionPrincipalStorage.get(), repository },
			ENTITY: result,
			FUNCTION_TYPE: EApiFunctionType.UPDATE,
			result: result,
		};

		const afterResult: E | undefined = await ApiSubscriberExecutor.executeFunctionSubscribers(constructor, result, EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER, executionContext);

		if (afterResult) {
			return afterResult;
		}

		return result;
	} catch (caughtError) {
		const entityInstance: E = new entity();

		const errorExecutionContext: IApiSubscriberFunctionErrorExecutionContext<E, IApiSubscriberFunctionExecutionContextData<E>> = {
			// The patch a BEFORE subscriber returned may be no plain data, which PATCH refuses without reading it.
			DATA: { criteria, eventManager, principal: ApiFunctionPrincipalStorage.get(), properties: patch ? readPatchErrorProperties(properties) : properties, repository },
			ENTITY: entityInstance,
			FUNCTION_TYPE: EApiFunctionType.UPDATE,
		};

		let error: unknown = caughtError;

		if (DatabaseTypeOrmIsEntityNotFound(caughtError)) {
			error = new NotFoundException(ErrorString({ entity, type: EErrorStringAction.NOT_FOUND }), { cause: caughtError });
		}

		if (DatabaseTypeOrmIsEntityMetadataNotFound(caughtError)) {
			error = new InternalServerErrorException(ErrorString({ entity, type: EErrorStringAction.DATABASE_ERROR }), { cause: caughtError });
		}

		if (DatabaseTypeOrmIsForeignKeyViolation(caughtError)) {
			error = ErrorForeignKeyException(entity, EApiFunctionType.UPDATE, caughtError);
		}

		if (DatabaseTypeOrmIsUniqueViolation(caughtError)) {
			error = ErrorDuplicateKeyException(entity, caughtError);
		}

		if (error instanceof HttpException) {
			await ApiSubscriberExecutor.executeFunctionErrorSubscribers(constructor, entityInstance, EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR, errorExecutionContext, error);

			throw error;
		}

		LoggerUtility.getLogger("ApiFunctionUpdate").verbose(`Error updating entity ${entity.name}: ${FormatErrorEvidenceForLog(error)}`);
		await ApiSubscriberExecutor.executeFunctionErrorSubscribers(constructor, entityInstance, EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR, errorExecutionContext, error as Error);

		throw new InternalServerErrorException(
			ErrorString({
				entity: entity,
				type: EErrorStringAction.UPDATING_ERROR,
			}),
			{ cause: caughtError },
		);
	}
}

/**
 * Tells whether a relation the read loaded has to leave the save. The save writes only the relations the update names: one it does not name stays as the database holds it.
 * The read leaves out a soft deleted related row, so a loaded relation can miss what the row stores: a `null` where the key holds a value, a list without a soft deleted item. The save would write that as a cleared key, a removed link, or a cascaded related row that clears its own key. Without the relation the save writes none of it, so the stored value stays, whatever it holds, and no read of the stored key is needed.
 * A relation in the primary key of the row that loaded a row stays, because the save identifies the row through it, unless the update moves its other join columns.
 * @template E The entity type
 * @param {RelationMetadata} relation - Relation of the entity.
 * @param {E} mergedEntity - The row as the save would receive it.
 * @param {E} existingEntity - The row as the read loaded it.
 * @param {Partial<E>} updatedProperties - The update.
 * @returns {boolean} Whether the loaded relation has to leave the save.
 */
function isLoadedRelationLeavingSave<E extends IApiBaseEntity>(relation: RelationMetadata, mergedEntity: E, existingEntity: E, updatedProperties: Partial<E>): boolean {
	const loadedRelation: unknown = relation.getEntityValue(mergedEntity);

	if (loadedRelation === undefined || relation.getEntityValue(updatedProperties) !== undefined) {
		return false;
	}

	return loadedRelation === null || !isOwnedToOneRelation(relation) || !relation.joinColumns.some((column: TTypeOrmColumnMetadata): boolean => column.isPrimary) || isRelationKeyMoved(relation, existingEntity, updatedProperties);
}

/**
 * Tells whether the join columns of a relation live in the row of the entity: a many-to-one or the owning side of a one-to-one. The join columns of a many-to-many live in its link table.
 * @param {RelationMetadata} relation - Relation of the entity.
 * @returns {boolean} Whether the row owns the relation.
 */
function isOwnedToOneRelation(relation: RelationMetadata): boolean {
	return relation.isManyToOne || relation.isOneToOneOwner;
}

/**
 * Tells whether one OR branch of PATCH criteria addresses no row: it pins a primary column to two different values, which the scope merge writes as the match-nothing `In([])`, or as `And` of both equalities when one side is an operator, when the route path and the authorization scope name different values of one column.
 * A branch that names no primary column is no such branch, so a route without a complete primary equality still reaches the identity check.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native metadata owner.
 * @param {unknown} branch - One branch of a normalized native WHERE.
 * @returns {boolean} Whether the branch can match no row.
 */
function isPatchBranchMatchingNothing<E extends IApiBaseEntity>(repository: Repository<E>, branch: unknown): boolean {
	if (!branch || typeof branch !== "object") return false;

	return repository.metadata.primaryColumns.some((column: TTypeOrmColumnMetadata): boolean => {
		const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(branch, column.propertyName);

		return descriptor !== undefined && "value" in descriptor && isPatchMatchNothingPredicate(column, descriptor.value);
	});
}

/**
 * Tells whether PATCH criteria address no row, because every OR branch does not.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native metadata owner.
 * @param {TApiAuthorizationScopeWhere<E>} where - Detached native WHERE.
 * @returns {boolean} Whether the criteria can match no row.
 */
function isPatchCriteriaMatchingNothing<E extends IApiBaseEntity>(repository: Repository<E>, where: TApiAuthorizationScopeWhere<E>): boolean {
	const normalized: TApiAuthorizationScopeWhere<E> = AuthorizationScopeMergeWhere(undefined, where);
	const branches: Array<unknown> = Array.isArray(normalized) ? normalized : [normalized];

	return branches.every((branch: unknown): boolean => isPatchBranchMatchingNothing(repository, branch));
}

/**
 * Tells whether two primary tuples name the same row, each column compared through its type.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native metadata owner.
 * @param {object} left - One tuple.
 * @param {object} right - The other tuple.
 * @returns {boolean} Whether both name the same row.
 */
function isPatchIdentityEqual<E extends IApiBaseEntity>(repository: Repository<E>, left: object, right: object): boolean {
	return repository.metadata.primaryColumns.every((column: TTypeOrmColumnMetadata): boolean => isPatchKeyEqual(column, Reflect.get(left, column.propertyName), Reflect.get(right, column.propertyName)));
}

/**
 * Tells whether a WHERE entry names a relation, directly or through an embedded column that holds one, with any defined value: a nested condition, an operator, a literal or null. TypeORM's UPDATE cannot join and reads a value on a relation as a related entity, so an operator or a literal there compiles to a comparison with no key, bound to NULL; the locking key read compiles every such entry as the read does, and the entry leaves the UPDATE.
 * @param {EntityMetadata} metadata - Metadata of the written entity.
 * @param {string} propertyPath - Property path of the entry.
 * @param {unknown} value - Condition of the entry.
 * @returns {boolean} Whether the entry is checked by the locking key read instead of the UPDATE.
 */
function isPatchJoinCondition(metadata: EntityMetadata, propertyPath: string, value: unknown): boolean {
	// TypeORM skips an undefined entry, so it names nothing.
	if (value === undefined) return false;

	if (metadata.hasRelationWithPropertyPath(propertyPath)) return true;

	if (value === null || typeof value !== "object" || value instanceof Date || ArrayBuffer.isView(value) || InstanceChecker.isFindOperator(value)) return false;

	return metadata.hasEmbeddedWithPropertyPath(propertyPath) && Object.entries(value).some(([key, item]: [string, unknown]): boolean => isPatchJoinCondition(metadata, `${propertyPath}.${key}`, item));
}

/**
 * Tells whether two literals of a primary column name the same key, compared through the column type as the database compares them.
 * @param {TTypeOrmColumnMetadata} column - Primary column.
 * @param {unknown} left - One literal.
 * @param {unknown} right - The other literal.
 * @returns {boolean} Whether both name the same key.
 */
function isPatchKeyEqual(column: TTypeOrmColumnMetadata, left: unknown, right: unknown): boolean {
	return isDeepStrictEqual(readPatchKeyValue(column, left), readPatchKeyValue(column, right));
}

/**
 * Tells whether a predicate matches no value: an empty `In`, or a conjunction, nested ones included, that holds one or names two literal equalities of different keys, as the scope merge reads two different values of one column.
 * @param {TTypeOrmColumnMetadata} column - Primary column the predicate compares.
 * @param {unknown} value - Native literal or WHERE operator.
 * @returns {boolean} Whether no value satisfies the predicate.
 */
function isPatchMatchNothingPredicate(column: TTypeOrmColumnMetadata, value: unknown): boolean {
	if (!InstanceChecker.isFindOperator(value) || !Array.isArray(value.value)) return false;

	if (value.type === "in") return value.value.length === 0;

	if (value.type !== "and") return false;
	const equalities: Array<unknown> = readPatchConjunctionEqualities(value);

	return (value.value as Array<unknown>).some((item: unknown): boolean => isPatchMatchNothingPredicate(column, item)) || equalities.some((item: unknown): boolean => !isPatchKeyEqual(column, item, equalities[0]));
}

/**
 * Tells whether the update gives the join columns of an owned to-one relation another value than the read loaded. A join column in the primary key does not count, because the save would read it as the key of another row.
 * @template E The entity type
 * @param {RelationMetadata} relation - Owning to-one relation.
 * @param {E} existingEntity - The row as the read loaded it.
 * @param {Partial<E>} updatedProperties - The update.
 * @returns {boolean} Whether the update moves the relation.
 */
function isRelationKeyMoved<E extends IApiBaseEntity>(relation: RelationMetadata, existingEntity: E, updatedProperties: Partial<E>): boolean {
	if (!isOwnedToOneRelation(relation)) {
		return false;
	}

	const movedColumns: Array<TTypeOrmColumnMetadata> = relation.joinColumns.filter((column: TTypeOrmColumnMetadata): boolean => {
		const value: unknown = column.getEntityValue(updatedProperties);

		return value !== undefined && !isDeepStrictEqual(value, column.getEntityValue(existingEntity));
	});

	return movedColumns.length > 0 && movedColumns.every((column: TTypeOrmColumnMetadata): boolean => !column.isPrimary && column.isUpdate);
}

/**
 * Bounds a PATCH write whose WHERE names a relation: a nested condition, an operator, a literal or null on it. TypeORM's UPDATE cannot join and reads a value on a relation as a related entity, so a locking read of the row's key checks the whole WHERE, relations included, in the transaction of the write, and the UPDATE keeps the conditions on the row's own columns. The lock holds the row itself until the transaction ends, so the row's own columns cannot change between the check and the write. Related rows the WHERE reads are checked at the lock point but are not locked on PostgreSQL and CockroachDB, whose lock is `FOR UPDATE OF` the entity (MySQL's `FOR UPDATE` locks the related rows it reads too); the drivers TypeORM locks no row for run every transaction on one connection.
 * @template E Entity type.
 * @param {Repository<E>} repository - Transaction-bound repository of the write.
 * @param {TApiFunctionGetProperties<E>} readProperties - Effective options of the protected read, whose soft delete visibility the check keeps.
 * @param {Array<FindOptionsWhere<E>> | FindOptionsWhere<E>} where - Whole WHERE of the write: the effective read scope and the primary identity.
 * @returns {Promise<Array<FindOptionsWhere<E>> | FindOptionsWhere<E>>} The WHERE the UPDATE takes: the given one when it names no relation, otherwise its conditions on the row's own columns.
 * @throws {NotFoundException} When the locking read finds no row inside the WHERE.
 */
async function lockPatchRelationScope<E extends IApiBaseEntity>(repository: Repository<E>, readProperties: TApiFunctionGetProperties<E>, where: Array<FindOptionsWhere<E>> | FindOptionsWhere<E>): Promise<Array<FindOptionsWhere<E>> | FindOptionsWhere<E>> {
	const metadata: EntityMetadata = repository.metadata;
	const branches: Array<FindOptionsWhere<E>> = Array.isArray(where) ? where : [where];
	const hasJoinCondition: boolean = branches.some((branch: FindOptionsWhere<E>): boolean => Object.entries(branch).some(([key, value]: [string, unknown]): boolean => isPatchJoinCondition(metadata, key, value)));

	// Every branch keeps its own conditions and the primary identity, so the UPDATE never addresses more than the locked row.
	const readOwnBranch: (branch: FindOptionsWhere<E>) => FindOptionsWhere<E> = (branch: FindOptionsWhere<E>): FindOptionsWhere<E> => Object.fromEntries(Object.entries(branch).filter(([key, value]: [string, unknown]): boolean => !isPatchJoinCondition(metadata, key, value))) as FindOptionsWhere<E>;

	if (!hasJoinCondition) return where;

	if (!(await DatabaseTypeOrmLockRow(repository, where, readProperties.withDeleted === true))) throw new NotFoundException(ErrorString({ entity: metadata.target as new () => E, type: EErrorStringAction.NOT_FOUND }));

	return Array.isArray(where) ? where.map((branch: FindOptionsWhere<E>): FindOptionsWhere<E> => readOwnBranch(branch)) : readOwnBranch(where);
}

/**
 * Checks the conditions BEFORE subscribers added to a SAVE update on the row it is about to write: a locking read by the row's key, the scope the read addressed it through, and the conditions, in the transaction of the write.
 * @template E Entity type.
 * @param {Repository<E>} repository - Transaction-bound repository of the write.
 * @param {ApiFunctionWriteCondition<E>} writeCondition - Conditions of the BEFORE subscribers.
 * @param {TApiAuthorizationScopeWhere<E>} writeScope - Criteria and generated route scope of the read.
 * @param {E} existingEntity - Row the read loaded.
 * @throws {NotFoundException} When the row no longer meets the scope and the conditions.
 */
async function lockSaveWriteCondition<E extends IApiBaseEntity>(repository: Repository<E>, writeCondition: ApiFunctionWriteCondition<E>, writeScope: TApiAuthorizationScopeWhere<E>, existingEntity: E): Promise<void> {
	const keyWhere: FindOptionsWhere<E> | undefined = repository.metadata.getEntityIdMap(existingEntity) as FindOptionsWhere<E> | undefined;

	if (!keyWhere) throw ErrorException("UPDATE read a row without a complete primary key");
	const where: TApiAuthorizationScopeWhere<E> = writeCondition.apply(AuthorizationScopeMergeWhere(writeScope, keyWhere));
	DatabaseTypeOrmAssertRequiredWhere(where);

	// A row the read saw soft-deleted was read with deleted rows included; otherwise the row must still not be soft-deleted, so a concurrent soft delete is a miss.
	if (!(await DatabaseTypeOrmLockRow(repository, where, DatabaseTypeOrmIsSoftDeleted(repository.metadata, existingEntity)))) throw new NotFoundException(ErrorString({ entity: repository.metadata.target as new () => E, type: EErrorStringAction.NOT_FOUND }));
}

/**
 * Treats enumerable own properties with an undefined value as omitted update fields.
 * Returns the original patch when no normalization is needed so subscriber identity remains stable.
 * @template E The entity type
 * @param {TApiFunctionUpdateProperties<E>} properties - Update patch to normalize
 * @returns {TApiFunctionUpdateProperties<E>} The original patch or a shallow normalized copy
 */
function normalizeUpdateProperties<E>(properties: TApiFunctionUpdateProperties<E>): TApiFunctionUpdateProperties<E> {
	const propertiesCandidate: unknown = properties;

	if (typeof propertiesCandidate !== "object" || propertiesCandidate === null || utilityTypes.isProxy(propertiesCandidate) || Array.isArray(propertiesCandidate)) {
		return properties;
	}

	const descriptors: Record<PropertyKey, PropertyDescriptor> = Object.getOwnPropertyDescriptors(propertiesCandidate);
	const keys: Array<PropertyKey> = Reflect.ownKeys(descriptors);

	const hasEnumerableUndefinedField: boolean = keys.some((key: PropertyKey): boolean => {
		const descriptor: PropertyDescriptor | undefined = descriptors[key];

		return typeof key === "string" && descriptor?.enumerable === true && "value" in descriptor && descriptor.value === undefined;
	});

	if (!hasEnumerableUndefinedField) {
		return properties;
	}

	const normalizedProperties: object = Object.create(Object.getPrototypeOf(propertiesCandidate) as null | object) as object;

	for (const key of keys) {
		const descriptor: PropertyDescriptor | undefined = descriptors[key];

		if (!descriptor || (typeof key === "string" && descriptor.enumerable && "value" in descriptor && descriptor.value === undefined)) {
			continue;
		}

		Object.defineProperty(normalizedProperties, key, descriptor);
	}

	return normalizedProperties as TApiFunctionUpdateProperties<E>;
}

/**
 * Reads the relations a read of the entity can load, on a table inheritance root those of its children too, inside an embedded column as well. A lazy relation stays out, because a read of the update never loads it.
 * @template E The entity type
 * @param {Repository<E>} repository - Native metadata owner.
 * @returns {ReadonlyArray<RelationMetadata>} The relations.
 */
function readLoadableRelations<E extends IApiBaseEntity>(repository: Repository<E>): ReadonlyArray<RelationMetadata> {
	// A repository test double may carry no metadata; it has no relations to read then.
	const relations: ReadonlyArray<RelationMetadata> = (repository.metadata as EntityMetadata | undefined)?.relations ?? [];

	return relations.filter((relation: RelationMetadata): boolean => !relation.isLazy);
}

/**
 * Reads the loadable to-one relations whose join columns live in the row of the entity.
 * @template E The entity type
 * @param {Repository<E>} repository - Native metadata owner.
 * @returns {ReadonlyArray<RelationMetadata>} The relations.
 */
function readOwnedToOneRelations<E extends IApiBaseEntity>(repository: Repository<E>): ReadonlyArray<RelationMetadata> {
	return readLoadableRelations(repository).filter((relation: RelationMetadata): boolean => isOwnedToOneRelation(relation));
}

/**
 * Reads the join column a null relation of the patch clears: the one join column of an owned to-one relation the patch names.
 * A relation over several join columns is refused, because a composite join column often also belongs to the primary key, the scope or another relation, which a cleared column would change too.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native metadata owner.
 * @param {string} key - Field of the patch whose value is null.
 * @returns {string | undefined} Property name of the join column, undefined when the field names no owned to-one relation.
 * @throws {BadRequestException} `PARAMETERS_NOT_VALID` when the relation joins over several columns.
 */
function readPatchClearedRelationColumn<E extends IApiBaseEntity>(repository: Repository<E>, key: string): string | undefined {
	const relation: RelationMetadata | undefined = readOwnedToOneRelations(repository).find((candidate: RelationMetadata): boolean => candidate.propertyPath === key && candidate.propertyName === key && !candidate.embeddedMetadata);

	if (!relation) return undefined;

	if (relation.joinColumns.length !== 1) throw createPatchParameterException(key, PATCH_RELATION_COMPOSITE_CLEAR_REJECTION_REASON);

	return relation.joinColumns[0]?.propertyName;
}

/**
 * Reads the literal equalities a conjunction holds, through nested conjunctions.
 * @param {unknown} value - Native literal or WHERE operator.
 * @returns {Array<unknown>} The literals, empty for any other predicate.
 */
function readPatchConjunctionEqualities(value: unknown): Array<unknown> {
	if (!InstanceChecker.isFindOperator(value)) return [];

	if (value.type === "equal") {
		const literal: unknown = InstanceChecker.isFindOperator(value.value) ? undefined : readPatchLiteral(value.value);

		return literal === undefined ? readPatchConjunctionEqualities(value.value) : [literal];
	}

	return value.type === "and" && Array.isArray(value.value) ? (value.value as Array<unknown>).flatMap((item: unknown): Array<unknown> => readPatchConjunctionEqualities(item)) : [];
}

/**
 * Reads why a value of a PATCH is no plain data, without running a getter or a proxy trap.
 * @param {unknown} value - Patch member, criteria or read options.
 * @param {boolean} isCriteria - Whether native WHERE operators and their functions count as data.
 * @param {WeakSet<object>} visited - Already inspected containers.
 * @returns {string | undefined} The rule the value breaks, undefined for plain data.
 */
function readPatchDataFailure(value: unknown, isCriteria: boolean = false, visited: WeakSet<object> = new WeakSet<object>()): string | undefined {
	if (utilityTypes.isProxy(value)) return "a proxy";

	if (typeof value === "function") return isCriteria ? undefined : "an executable value";

	if (value === null || typeof value !== "object" || visited.has(value)) return undefined;
	visited.add(value);

	if (value instanceof Date || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return undefined;
	const prototype: null | object = Object.getPrototypeOf(value) as null | object;

	if (!Array.isArray(value) && prototype !== null && prototype !== Object.prototype && !(isCriteria && InstanceChecker.isFindOperator(value))) return "a container other than a plain object, an array, a date or binary data";

	for (const key of Reflect.ownKeys(value)) {
		if (Array.isArray(value) && key === "length") continue;
		const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);

		if (typeof key !== "string" || !descriptor?.enumerable || !("value" in descriptor)) return "a symbol key, an accessor or a non-enumerable property";
		const failure: string | undefined = readPatchDataFailure(descriptor.value, isCriteria, visited);

		if (failure) return failure;
	}

	return undefined;
}

/**
 * Extracts a literal equality implied by a primary-column predicate.
 * @param {TTypeOrmColumnMetadata} column - Primary column the predicate compares.
 * @param {unknown} value - Native literal or WHERE operator.
 * @returns {unknown} The first literal of the equality, or undefined when no equality is proven.
 */
function readPatchEquality(column: TTypeOrmColumnMetadata, value: unknown): unknown {
	if (InstanceChecker.isFindOperator(value)) {
		if (value.type === "equal") return readPatchEquality(column, value.value);

		if (value.type !== "and" || !Array.isArray(value.value)) return undefined;
		const equalities: Array<unknown> = (value.value as Array<unknown>).map((item: unknown): unknown => readPatchEquality(column, item)).filter((item: unknown): boolean => item !== undefined);

		if (equalities.some((item: unknown): boolean => !isPatchKeyEqual(column, item, equalities[0]))) throw ErrorException(`PATCH primary equality of "${column.propertyName}" is ambiguous: the criteria name several keys`);

		return equalities[0];
	}

	return readPatchLiteral(value);
}

/**
 * Reads the criteria the error subscribers of a PATCH receive: the criteria when they are plain data, none otherwise.
 * @template E Entity type.
 * @param {TApiFunctionUpdateCriteria<E>} criteria - Criteria of the caller.
 * @returns {TApiFunctionUpdateCriteria<E> | undefined} The criteria, or undefined when they hold a proxy, a getter or another value PATCH refuses without reading.
 */
function readPatchErrorCriteria<E extends IApiBaseEntity>(criteria: TApiFunctionUpdateCriteria<E>): TApiFunctionUpdateCriteria<E> | undefined {
	return readPatchDataFailure(criteria, true) === undefined ? criteria : undefined;
}

/**
 * Reads the patch the error subscribers of a PATCH receive: a detached plain copy of the patch, so no subscriber reads the caller's live object.
 * @template E Entity type.
 * @param {TApiFunctionUpdateProperties<E>} properties - Patch of the caller or of the BEFORE subscribers.
 * @returns {TApiFunctionUpdateProperties<E> | undefined} The copy, or undefined when the patch is no data record of plain data: a proxy, a getter or another value PATCH refuses without reading.
 */
function readPatchErrorProperties<E extends IApiBaseEntity>(properties: TApiFunctionUpdateProperties<E>): TApiFunctionUpdateProperties<E> | undefined {
	return readPatchRecordFailure(properties) === undefined ? ApiControllerGeneratedSecuritySnapshot.detach(properties) : undefined;
}

/**
 * Pins one complete direct primary tuple shared by every original OR branch that can match a row.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native transaction-bound repository.
 * @param {TApiAuthorizationScopeWhere<E>} where - Detached native WHERE.
 * @returns {TApiFunctionUpdateCriteria<E>} Exact primary tuple.
 */
function readPatchIdentity<E extends IApiBaseEntity>(repository: Repository<E>, where: TApiAuthorizationScopeWhere<E>): TApiFunctionUpdateCriteria<E> {
	assertPatchCriteria(where, "criteria");
	const normalized: TApiAuthorizationScopeWhere<E> = AuthorizationScopeMergeWhere(undefined, where);
	const branches: Array<unknown> = Array.isArray(normalized) ? normalized : [normalized];
	const columns: Array<TTypeOrmColumnMetadata> = repository.metadata.primaryColumns;

	if (columns.length === 0 || columns.some((column: TTypeOrmColumnMetadata): boolean => Boolean(column.embeddedMetadata) || column.propertyPath !== column.propertyName || column.isVirtual || column.isVirtualProperty)) throw ErrorException(`PATCH requires a primary key of direct columns, which entity "${repository.metadata.name}" does not have`);
	let identity: Record<string, unknown> | undefined;

	for (const branch of branches) {
		// A branch that addresses no row adds no row to the write, so it names no identity.
		if (isPatchBranchMatchingNothing(repository, branch)) continue;

		if (!branch || typeof branch !== "object") throw ErrorException("PATCH requires a complete primary equality in every branch of its criteria");
		const tupleEntries: Array<[string, unknown]> = [];

		for (const column of columns) {
			const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(branch, column.propertyName);
			const value: unknown = descriptor && "value" in descriptor ? readPatchEquality(column, descriptor.value) : undefined;

			if (value === undefined) throw ErrorException("PATCH requires a complete primary equality in every branch of its criteria");
			tupleEntries.push([column.propertyName, value]);
		}

		const tuple: Record<string, unknown> = Object.fromEntries(tupleEntries);

		if (identity && !isPatchIdentityEqual(repository, identity, tuple)) throw ErrorException("PATCH primary identity differs between the branches of its criteria");
		identity = tuple;
	}

	return ApiControllerGeneratedSecuritySnapshot.detach(identity) as TApiFunctionUpdateCriteria<E>;
}

/**
 * Reads the key a literal of a primary column names, as the database reads it through the column type: an integer or decimal column reads the number a numeric text, number or bigint spells, so `1`, `"1"` and `"01"` name one key, and a UUID column reads either letter case as one key. A literal of any other column names itself.
 * Only the checks of PATCH that tell two literals apart read it: the database still compares the literals of the WHERE itself, so a value read as equal here that the database tells apart finds no row.
 * @param {TTypeOrmColumnMetadata} column - Primary column.
 * @param {unknown} value - Literal of the column.
 * @returns {unknown} The key the literal names.
 */
function readPatchKeyValue(column: TTypeOrmColumnMetadata, value: unknown): unknown {
	if (ApiControllerParametersIsIntegerColumn(column.type)) {
		if (typeof value === "bigint" || (typeof value === "number" && Number.isInteger(value))) return BigInt(value).toString();

		if (typeof value === "string" && PATCH_INTEGER_KEY_PATTERN.test(value)) return BigInt(value).toString();
	}

	if (ApiControllerParametersIsDecimalColumn(column.type)) {
		if (typeof value === "number" && Number.isFinite(value)) return String(value);

		if (typeof value === "string" && PATCH_DECIMAL_KEY_PATTERN.test(value)) return String(Number(value));
	}

	if ((column.type === "uuid" || column.generationStrategy === "uuid") && typeof value === "string") return value.toLowerCase();

	return value;
}

/**
 * Reads a literal a primary-column equality can pin.
 * @param {unknown} value - Candidate literal.
 * @returns {unknown} The literal, or undefined when the value is no finite number, bigint, boolean, string, date or binary.
 */
function readPatchLiteral(value: unknown): unknown {
	if (value === null || value === undefined) return undefined;

	if (typeof value === "number") return Number.isFinite(value) ? value : undefined;

	return ["bigint", "boolean", "string"].includes(typeof value) || value instanceof Date || ArrayBuffer.isView(value) ? value : undefined;
}

/**
 * Reads which member of a patch breaks its shape and the rule it breaks, without running a getter or a proxy trap.
 * @param {unknown} properties - Caller or subscriber patch.
 * @returns {[string, string] | undefined} The member, `(patch)` for the patch itself, and the rule; undefined for a data record of plain data.
 */
function readPatchRecordFailure(properties: unknown): [string, string] | undefined {
	// A proxy is told apart first: `Array.isArray` reads through it and throws on a revoked one.
	if (!properties || typeof properties !== "object" || utilityTypes.isProxy(properties) || Array.isArray(properties)) return ["(patch)", "a patch must be a data record"];

	for (const key of Reflect.ownKeys(properties)) {
		const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(properties, key);

		if (typeof key !== "string" || !descriptor?.enumerable || !("value" in descriptor)) return [String(key), "a patch member must be an enumerable data property with a string key"];
		const failure: string | undefined = readPatchDataFailure(descriptor.value);

		if (failure) return [key, `a patch member must hold plain data, not ${failure}`];
	}

	return undefined;
}

/**
 * Reads the actual GET projection and admits only direct columns. Relation loads are no concern here: PATCH's own read of the row leaves them out.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native repository metadata owner.
 * @param {TApiFunctionGetProperties<E>} properties - Captured effective GET options.
 * @returns {ReadonlySet<string>} Direct selected physical column names.
 */
function readPatchSelectedColumns<E extends IApiBaseEntity>(repository: Repository<E>, properties: TApiFunctionGetProperties<E>): ReadonlySet<string> {
	assertPatchCriteria(properties, "read options");
	const metadata: EntityMetadata = repository.metadata;

	if (properties.lock) throw ErrorException("PATCH requires a read without an initial row lock: a GET subscriber must not set lock");
	const columns: Array<TTypeOrmColumnMetadata> = metadata.columns.filter((column: TTypeOrmColumnMetadata): boolean => !column.embeddedMetadata && !column.isVirtual && !column.isVirtualProperty && column.propertyPath === column.propertyName);
	const selected: Set<string> = new Set<string>();
	const selection: unknown = properties.select;

	if (selection === undefined) {
		if (metadata.columns.some((column: TTypeOrmColumnMetadata): boolean => Boolean(column.embeddedMetadata) && column.isSelect)) throw ErrorException(`PATCH default selection must not hydrate embedded columns of entity "${metadata.name}": a GET subscriber must select direct columns`);

		for (const column of columns) if (column.isSelect) selected.add(column.propertyName);
	} else if (Array.isArray(selection)) {
		for (const key of selection) {
			if (typeof key !== "string" || !columns.some((column: TTypeOrmColumnMetadata): boolean => column.propertyName === key)) throw ErrorException("PATCH select must name direct physical columns");
			selected.add(key);
		}
	} else if (selection && typeof selection === "object") {
		for (const [key, value] of Object.entries(selection)) {
			if (typeof value !== "boolean" || !columns.some((column: TTypeOrmColumnMetadata): boolean => column.propertyName === key)) throw ErrorException("PATCH select must be a flat column projection");

			if (value) selected.add(key);
		}
	} else throw ErrorException("PATCH select must be a nonempty direct projection");

	if (selected.size === 0 || metadata.primaryColumns.some((column: TTypeOrmColumnMetadata): boolean => !selected.has(column.propertyName))) throw ErrorException("PATCH select must include every primary column");

	return selected;
}

/**
 * Builds an isolated supplied-column SET without merging the earlier entity.
 * A null owned to-one relation over one join column clears that column, so it is written as the column set to null.
 * @template E Entity type.
 * @param {Repository<E>} repository - Native metadata owner.
 * @param {ReadonlySet<string>} selected - Actual selected physical columns.
 * @param {TApiFunctionUpdateProperties<E>} properties - The patch the BEFORE subscribers returned, the caller's patch when none returned one.
 * @returns {TApiFunctionUpdateProperties<E>} Detached writable values, with undefined omitted.
 * @throws {BadRequestException} `PARAMETERS_NOT_VALID`, with the member and the rule in the verbose log, when the patch breaks the shape `assertPatchRecord` checks (no data record; a symbol key, an accessor, a non-enumerable property, a function, a proxy or another container at any depth), when a field is no selected writable physical column, when a null relation joins over several columns, or when a field names its column twice with different values.
 */
function readPatchValues<E extends IApiBaseEntity>(repository: Repository<E>, selected: ReadonlySet<string>, properties: TApiFunctionUpdateProperties<E>): TApiFunctionUpdateProperties<E> {
	assertPatchRecord(properties);
	const values: Map<string, unknown> = new Map<string, unknown>();

	for (const [key, value] of Object.entries(properties as Record<string, unknown>)) {
		if (value === undefined) continue;
		const columnName: string = value === null ? (readPatchClearedRelationColumn(repository, key) ?? key) : key;
		const column: TTypeOrmColumnMetadata | undefined = repository.metadata.columns.find((candidate: TTypeOrmColumnMetadata): boolean => candidate.propertyName === columnName && candidate.propertyPath === columnName && !candidate.embeddedMetadata && !candidate.isVirtual && !candidate.isVirtualProperty);

		if (!column || !selected.has(columnName) || !column.isUpdate || column.isGenerated || column.isPrimary || column.isCreateDate || column.isUpdateDate || column.isVersion || column.isDeleteDate) throw createPatchParameterException(key, PATCH_COLUMN_REJECTION_REASON);

		// A relation and its own join column both in the patch must agree, since one SET receives a single value for the column.
		if (values.has(columnName) && !isDeepStrictEqual(values.get(columnName), value)) throw createPatchParameterException(key, PATCH_RELATION_CONFLICT_REJECTION_REASON);
		values.set(columnName, value);
	}

	return ApiControllerGeneratedSecuritySnapshot.detach(Object.fromEntries(values)) as TApiFunctionUpdateProperties<E>;
}

/**
 * Builds what the saved entity gives a to-one relation the update moved away from the row it loaded: a reference with the join column values the row now holds, or null when a column holds none, so subscribers and direct callers never read the row the relation left.
 * @template E The entity type
 * @param {RelationMetadata} relation - The moved relation.
 * @param {E} savedEntity - The saved entity.
 * @param {E} existingEntity - The row as the read loaded it, which names a join column the entity does not declare.
 * @returns {ObjectLiteral | null} The reference.
 */
function readRelationReference<E extends IApiBaseEntity>(relation: RelationMetadata, savedEntity: E, existingEntity: E): null | ObjectLiteral {
	const reference: ObjectLiteral = {};

	for (const column of relation.joinColumns) {
		const savedValue: unknown = column.getEntityValue(savedEntity);
		const value: unknown = savedValue === undefined ? column.getEntityValue(existingEntity) : savedValue;

		if (value === null || value === undefined) {
			return null;
		}

		column.referencedColumn?.setEntityValue(reference, value);
	}

	return reference;
}

/**
 * Takes a loaded relation out of the entity a save receives. An embedded column on the way to it is copied first, because the row the read loaded shares it and subscribers still read that row.
 * @param {RelationMetadata} relation - The relation that leaves the save.
 * @param {ObjectLiteral} mergedEntity - The entity the save receives.
 */
function removeRelationFromSave(relation: RelationMetadata, mergedEntity: ObjectLiteral): void {
	let holder: ObjectLiteral = mergedEntity;

	for (const propertyName of relation.embeddedMetadata?.parentPropertyNames ?? []) {
		const embedded: ObjectLiteral = holder[propertyName] as ObjectLiteral;
		const copy: ObjectLiteral = Object.assign(Object.create(Object.getPrototypeOf(embedded) as null | object) as ObjectLiteral, embedded);
		holder[propertyName] = copy;
		holder = copy;
	}

	Reflect.deleteProperty(holder, relation.propertyName);
}
