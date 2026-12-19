import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerPropertiesRouteBaseRelationsRequest, IApiControllerPropertiesRouteBaseRelationsResponse } from "@interface/decorator/api";
import type { Type } from "@nestjs/common";
import type { TApiEntityReference } from "@type/api-entity-reference.type";
import type { TTypeOrmInheritanceMetadataArguments, TTypeOrmMetadataArgumentsStorage, TTypeOrmRelationMetadataArguments } from "@type/utility/typeorm";
import type { EntityMetadata } from "typeorm";

import { ApiControllerGeneratedDisabledFunction } from "@class/api/controller/generated/disabled-function.class";
import { ApiServiceBase } from "@class/api/service-base.class";
import { EApiControllerRelationReferenceShape, EApiFunctionTransactionMode, EApiFunctionType, EApiRouteType } from "@enum/decorator/api";
import { ApiControllerHasResponseRelationInclude } from "@utility/api/controller/has-response-relation-include.utility";
import { DatabaseTypeOrmGetChildEntities } from "@utility/database/typeorm/get/child-entities.utility";
import { DatabaseTypeOrmIsInverseSideRelation } from "@utility/database/typeorm/is/inverse-side-relation.utility";
import { DatabaseTypeOrmIsRepository } from "@utility/database/typeorm/is/repository.utility";
import { EnumIsValue } from "@utility/enum/is-value.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { GetClassHierarchy } from "@utility/get/class-hierarchy.utility";
import { getMetadataArgsStorage, Repository } from "typeorm";

const REQUEST_RELATION_LOCK_MODES: ReadonlySet<unknown> = new Set<unknown>(["pessimistic_read", "pessimistic_write"]);
const REQUEST_RELATIONS_BOOTSTRAP_CHECKS: WeakMap<object, Array<(controller: unknown) => void>> = new WeakMap<object, Array<(controller: unknown) => void>>();
// Response includes already walked, by the metadata of the entity they were walked against, so a request repeats no walk.
const RESPONSE_INCLUDES_CHECKED: WeakMap<EntityMetadata, WeakSet<object>> = new WeakMap<EntityMetadata, WeakSet<object>>();

export class ApiControllerRequestRelationsValidator {
	/**
	 * Checks what only exists once the application runs: the service of every enabled include, whose GET function `@ApiService` must not disable,
	 * and nested include keys, whose relation types are lazy until TypeORM has built its metadata.
	 * Nested keys follow TypeORM, because the include is passed to the find of the related service.
	 * @param {unknown} controller - Controller instance with its injected services.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {IApiControllerPropertiesRouteBaseRelationsRequest<E>} relationConfig - Request relation configuration of the route.
	 * @returns {void}
	 * @template E - The entity type
	 */
	public static assertLoaded<E extends IApiBaseEntity>(controller: unknown, owner: string, relationConfig: IApiControllerPropertiesRouteBaseRelationsRequest<E>): void {
		const load: IApiControllerPropertiesRouteBaseRelationsRequest<E>["load"] = relationConfig.load;
		const services: Record<string, string | undefined> = load?.services ?? {};

		for (const [relationKey, includeValue] of Object.entries((load?.include ?? {}) as Record<string, unknown>)) {
			if (includeValue === false) {
				continue;
			}

			const serviceName: string = services[relationKey] ?? `${relationKey}Service`;
			const service: unknown = (controller as Record<string, unknown>)[serviceName];

			if (!service) {
				throw ErrorException(`${owner} relations.request key "${relationKey}" needs the service ${serviceName} on the controller`);
			}

			if (!(service instanceof ApiServiceBase)) {
				throw ErrorException(`${owner} relations.request key "${relationKey}" needs ${serviceName} to be an instance of ApiServiceBase`);
			}

			if (ApiControllerGeneratedDisabledFunction.isDisabled(service, EApiFunctionType.GET)) {
				throw ErrorException(`${owner} relations.request key "${relationKey}" reads the related row through the GET function of ${serviceName} (service "${service.constructor.name}"), but @ApiService disables that function with functions.get.generation.isEnabled: false. Enable the function, or leave "${relationKey}" out of relations.request.load.include.`);
			}

			const repository: unknown = (service as { repository?: unknown }).repository;

			if (typeof includeValue === "object" && repository instanceof Repository) {
				this.assertNestedKeys(repository.metadata, includeValue as Record<string, unknown>, owner, "request", relationKey);
			}
		}
	}

	/**
	 * Walks the nested keys of a response include the way TypeORM does for find options: below each top-level relation or embedded property, every key, enabled or not, is a relation or an embedded property.
	 * It reads the entity metadata TypeORM builds, so it waits for an initialized data source: a data source the application starts later is walked on the first request.
	 * Each include is walked once per entity metadata, so a request that runs it again before its first query costs a lookup.
	 * @param {unknown} repository - Repository of the controller service, as the service exposes it.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined} relationConfig - Response relation configuration of the route.
	 * @returns {void}
	 * @throws {Error} When a nested include key is not a relation or embedded property of the entity it is read on.
	 * @template E - The entity type
	 */
	public static assertResponseKeys<E extends IApiBaseEntity>(repository: unknown, owner: string, relationConfig: IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined): void {
		const include: unknown = relationConfig?.load?.include;

		if (!this.isObject(include) || !DatabaseTypeOrmIsRepository(repository) || !repository.manager.dataSource.isInitialized) {
			return;
		}

		const metadata: EntityMetadata = repository.metadata;
		const checked: WeakSet<object> = RESPONSE_INCLUDES_CHECKED.get(metadata) ?? new WeakSet<object>();

		if (checked.has(include)) {
			return;
		}

		for (const [relationKey, includeValue] of Object.entries(include)) {
			if (!this.isObject(includeValue)) {
				continue;
			}

			const relation: ReturnType<EntityMetadata["findRelationWithPropertyPath"]> = metadata.findRelationWithPropertyPath(relationKey);

			if (relation) {
				this.assertNestedKeys(relation.inverseEntityMetadata, includeValue, owner, "response", relationKey);
			} else if (metadata.findEmbeddedWithPropertyPath(relationKey)) {
				this.assertNestedKeys(metadata, includeValue, owner, "response", relationKey, relationKey);
			}
		}

		checked.add(include);
		RESPONSE_INCLUDES_CHECKED.set(metadata, checked);
	}

	/**
	 * Refuses response relations that would fail every request: nested include keys that are not relations or embedded properties of the related entity,
	 * and, on a custom route, a reload of each response row through the GET function of a controller `service` that `@ApiService` disables.
	 * @param {unknown} controller - Controller instance with its injected service.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined} relationConfig - Response relation configuration of the route.
	 * @param {boolean} isCustomRoute - Whether the route is an `@ApiRouteCustom` route, which reloads its response rows through the controller service.
	 * @returns {void}
	 * @throws {Error} When a nested include key is not a relation or embedded property, or a custom route reloads through a disabled GET function.
	 * @template E - The entity type
	 */
	public static assertResponseLoaded<E extends IApiBaseEntity>(controller: unknown, owner: string, relationConfig: IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined, isCustomRoute: boolean): void {
		const service: unknown = (controller as { service?: unknown } | null | undefined)?.service;

		if (isCustomRoute && typeof service === "object" && service !== null && ApiControllerGeneratedDisabledFunction.isDisabled(service, EApiFunctionType.GET)) {
			throw ErrorException(`${owner} relations.response.load.include reloads each response row with its relations through the GET function of the controller service (service "${service.constructor.name}"), but @ApiService disables that function with functions.get.generation.isEnabled: false. Enable the function, or leave relations.response.load.include out.`);
		}

		this.assertResponseKeys((service as { repository?: unknown } | null | undefined)?.repository, owner, relationConfig);
	}

	/**
	 * Fails startup on a request relation configuration that would fail at request time, however it is requested.
	 * Automator requires a relation written through a route to exist on the route entity or a parent class.
	 * This is its own rule, not a TypeORM limit: a relation of one child entity does not belong to the other rows a controller over the root writes.
	 * A lock on a route with transaction mode NONE is one of those, because the route never runs in a transaction.
	 * Other modes pass: an outer scope can supply the transaction, so its absence stays a request-time error.
	 * So is a `OneToMany` or inverse `OneToOne` reference on a CREATE route: a create only inserts, and binding an existing row writes that row.
	 * @param {TApiEntityReference} entity - Entity of the route.
	 * @param {string} owner - Route description that prefixes the message, such as `Controller UserController route create`.
	 * @param {IApiControllerPropertiesRouteBaseRelationsRequest<E> | undefined} relationConfig - Request relation configuration of the route.
	 * @param {EApiFunctionTransactionMode} [transactionMode] - Transaction mode of a generated route; a custom route has none.
	 * @param {EApiRouteType} [routeType] - Type of the route: the generated route type, or the `route.type` a custom route declares.
	 * @returns {void}
	 * @template E - The entity type
	 */
	public static assertStatic<E extends IApiBaseEntity>(entity: TApiEntityReference, owner: string, relationConfig: IApiControllerPropertiesRouteBaseRelationsRequest<E> | undefined, transactionMode?: EApiFunctionTransactionMode, routeType?: EApiRouteType): void {
		const load: IApiControllerPropertiesRouteBaseRelationsRequest<E>["load"] = relationConfig?.load;

		if (!load) {
			return;
		}

		this.assertReference(owner, relationConfig?.reference);

		if (!this.isObject(load.include)) {
			throw ErrorException(`${owner} relations.request.load.include must be an object`);
		}

		if (load.locks !== undefined && !this.isObject(load.locks)) {
			throw ErrorException(`${owner} relations.request.load.locks must be an object`);
		}

		const include: Record<string, unknown> = load.include;
		const locks: Record<string, unknown> = load.locks ?? {};
		const services: Record<string, string | undefined> = load.services ?? {};
		const relationNames: Set<string> = new Set<string>(this.getRelationNames(entity));

		for (const relationKey of [...Object.keys(include), ...Object.keys(locks)]) {
			this.assertRelationKey(entity, owner, relationKey, relationNames);
		}

		for (const [relationKey, includeValue] of Object.entries(include)) {
			if (includeValue !== true && includeValue !== false && !this.isObject(includeValue)) {
				throw ErrorException(`${owner} relations.request key "${relationKey}" must include true, false or an object of nested relations`);
			}

			if (includeValue !== false && services[relationKey] === "") {
				throw ErrorException(`${owner} relations.request key "${relationKey}" must not override its service with an empty name`);
			}

			if (includeValue !== false && routeType === EApiRouteType.CREATE && DatabaseTypeOrmIsInverseSideRelation(entity, relationKey)) {
				throw ErrorException(`${owner} relations.request key "${relationKey}" references existing rows whose foreign key lives in the related row, a OneToMany or the inverse side of a OneToOne, so binding one would update that row, and a create only inserts. Remove "${relationKey}" from the include, and bind existing rows through the UPDATE of the related row, setting its reference to ${String(entity.name)}.`);
			}
		}

		for (const [relationKey, relationLock] of Object.entries(locks)) {
			this.assertLock(owner, relationKey, relationLock, include, load.relationLoadStrategy);
		}

		if (transactionMode === EApiFunctionTransactionMode.NONE && Object.keys(locks).length > 0) {
			throw ErrorException(`${owner} relations.request.load.locks cannot be used with transaction mode NONE, because a lock needs an active transaction`);
		}
	}

	/**
	 * Validates the static request relation configuration of a route, and schedules the checks that need the running application.
	 * The application bootstrap hook is added once per class. A REQUEST-scoped controller gets no such hook from Nest, so those checks stay at request time for it.
	 * @param {object} prototype - Prototype of the controller class.
	 * @param {TApiEntityReference} entity - Entity of the route.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {IApiControllerPropertiesRouteBaseRelationsRequest<E> | undefined} relationConfig - Request relation configuration of the route.
	 * @param {EApiFunctionTransactionMode} [transactionMode] - Transaction mode of a generated route; a custom route has none.
	 * @param {EApiRouteType} [routeType] - Type of the route: the generated route type, or the `route.type` a custom route declares.
	 * @returns {void}
	 * @template E - The entity type
	 */
	public static register<E extends IApiBaseEntity>(prototype: object, entity: TApiEntityReference, owner: string, relationConfig: IApiControllerPropertiesRouteBaseRelationsRequest<E> | undefined, transactionMode?: EApiFunctionTransactionMode, routeType?: EApiRouteType): void {
		this.assertStatic<E>(entity, owner, relationConfig, transactionMode, routeType);

		if (!relationConfig?.load) {
			return;
		}

		this.addBootstrapCheck(prototype, (controller: unknown): void => {
			ApiControllerRequestRelationsValidator.assertLoaded(controller, owner, relationConfig);
		});
	}

	/**
	 * Registers the checks of a route's response relations for application bootstrap: nested include keys must be relations or embedded properties of the related entity,
	 * and a custom route, which reloads each response row with its relations through the GET function of the controller `service`, needs `@ApiService` to leave that function enabled.
	 * A REQUEST-scoped controller gets no bootstrap hook from Nest, so for it the route runs the same checks on its first request, before its first query.
	 * @param {object} prototype - Prototype of the controller class.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined} relationConfig - Response relation configuration of the route.
	 * @param {boolean} isCustomRoute - Whether the route is an `@ApiRouteCustom` route.
	 * @returns {void}
	 * @template E - The entity type
	 */
	public static registerResponse<E extends IApiBaseEntity>(prototype: object, owner: string, relationConfig: IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined, isCustomRoute: boolean): void {
		if (!ApiControllerHasResponseRelationInclude(relationConfig?.load?.include)) {
			return;
		}

		this.addBootstrapCheck(prototype, (controller: unknown): void => {
			ApiControllerRequestRelationsValidator.assertResponseLoaded(controller, owner, relationConfig, isCustomRoute);
		});
	}

	/**
	 * Adds a check to the application bootstrap hook of a controller class, installing the hook once per class.
	 * @param {object} prototype - Prototype of the controller class.
	 * @param {(controller: unknown) => void} check - Check that receives the controller instance.
	 * @returns {void}
	 */
	private static addBootstrapCheck(prototype: object, check: (controller: unknown) => void): void {
		const checks: Array<(controller: unknown) => void> | undefined = REQUEST_RELATIONS_BOOTSTRAP_CHECKS.get(prototype);

		if (checks) {
			checks.push(check);

			return;
		}

		const registeredChecks: Array<(controller: unknown) => void> = [check];
		const controllerHook: (() => unknown) | undefined = (prototype as { onApplicationBootstrap?: () => unknown }).onApplicationBootstrap;

		REQUEST_RELATIONS_BOOTSTRAP_CHECKS.set(prototype, registeredChecks);

		(prototype as { onApplicationBootstrap?: () => unknown }).onApplicationBootstrap = async function (this: unknown): Promise<void> {
			for (const registeredCheck of registeredChecks) {
				registeredCheck(this);
			}

			await controllerHook?.call(this);
		};
	}

	/**
	 * Rejects a lock that request time would reject: without an enabled include, with an unknown mode, or on nested relations without query loading.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {string} relationKey - Locked relation.
	 * @param {unknown} relationLock - Lock configuration.
	 * @param {Record<string, unknown>} include - Include map of the route.
	 * @param {unknown} relationLoadStrategy - Configured relation load strategy.
	 * @returns {void}
	 */
	private static assertLock(owner: string, relationKey: string, relationLock: unknown, include: Record<string, unknown>, relationLoadStrategy: unknown): void {
		if (!Object.prototype.hasOwnProperty.call(include, relationKey) || include[relationKey] === false) {
			throw ErrorException(`${owner} relations.request lock "${relationKey}" requires a matching enabled include`);
		}

		if (!this.isObject(relationLock)) {
			throw ErrorException(`${owner} relations.request lock "${relationKey}" must be an object`);
		}

		if (!REQUEST_RELATION_LOCK_MODES.has(relationLock.mode)) {
			throw ErrorException(`${owner} relations.request lock "${relationKey}" mode must be pessimistic_read or pessimistic_write`);
		}

		if (include[relationKey] !== true && relationLoadStrategy !== "query") {
			throw ErrorException(`${owner} relations.request lock "${relationKey}" with nested relations requires relationLoadStrategy query`);
		}
	}

	/**
	 * Walks a nested include the way TypeORM does for find options: every key, enabled or not, is a relation or an embedded property.
	 * @param {EntityMetadata} metadata - Metadata of the entity the keys belong to.
	 * @param {Record<string, unknown>} include - Nested include map.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {"request" | "response"} section - Relation section of the route the include belongs to, named in the message.
	 * @param {string} path - Include path walked so far.
	 * @param {string} [embeddedPrefix] - Property path of the embedded property being walked.
	 * @returns {void}
	 */
	private static assertNestedKeys(metadata: EntityMetadata, include: Record<string, unknown>, owner: string, section: "request" | "response", path: string, embeddedPrefix?: string): void {
		for (const [key, value] of Object.entries(include)) {
			const propertyPath: string = embeddedPrefix ? `${embeddedPrefix}.${key}` : key;
			const relation: ReturnType<EntityMetadata["findRelationWithPropertyPath"]> = metadata.findRelationWithPropertyPath(propertyPath);
			const isEmbedded: boolean = Boolean(metadata.findEmbeddedWithPropertyPath(propertyPath));

			if (!relation && !isEmbedded) {
				throw ErrorException(`${owner} relations.${section} key "${path}.${key}" is not a relation on ${metadata.name}. A nested include key names a relation or embedded property of ${metadata.name}, as TypeORM reads find relations: remove "${key}", and set "${path}" to true or {} to load it without nested relations.`);
			}

			if (!this.isObject(value)) {
				continue;
			}

			if (isEmbedded) {
				this.assertNestedKeys(metadata, value, owner, section, `${path}.${key}`, propertyPath);
			} else if (relation) {
				this.assertNestedKeys(relation.inverseEntityMetadata, value, owner, section, `${path}.${key}`);
			}
		}
	}

	/**
	 * Rejects the reference configurations that request time would reject.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {IApiControllerPropertiesRouteBaseRelationsRequest<IApiBaseEntity>["reference"] | undefined} reference - Reference configuration.
	 * @returns {void}
	 */
	private static assertReference(owner: string, reference: IApiControllerPropertiesRouteBaseRelationsRequest<IApiBaseEntity>["reference"] | undefined): void {
		if (!reference) {
			throw ErrorException(`${owner} relations.request.reference is required when relations.request.load is configured`);
		}

		if (!EnumIsValue(EApiControllerRelationReferenceShape, reference.shape)) {
			throw ErrorException(`${owner} relations.request.reference.shape must be OBJECT or SCALAR`);
		}

		if (reference.key?.length === 0) {
			throw ErrorException(`${owner} relations.request.reference.key must not be empty`);
		}
	}

	/**
	 * Rejects an include or lock key that is not a relation of the entity or a parent class.
	 * @param {TApiEntityReference} entity - Entity of the route.
	 * @param {string} owner - Route description that prefixes the message.
	 * @param {string} relationKey - Configured key.
	 * @param {ReadonlySet<string>} relationNames - Relations of the entity and its parent classes.
	 * @returns {void}
	 */
	private static assertRelationKey(entity: TApiEntityReference, owner: string, relationKey: string, relationNames: ReadonlySet<string>): void {
		if (relationNames.has(relationKey)) {
			return;
		}

		const entityName: string = String(entity.name);
		const childName: string | undefined = this.findDeclaringChildEntity(entity, relationKey);

		if (childName) {
			throw ErrorException(`${owner} relations.request key "${relationKey}" is declared only on child entity ${childName} of table inheritance root ${entityName}. Declare the relation on ${entityName} or use a controller for ${childName}.`);
		}

		throw ErrorException(`${owner} relations.request key "${relationKey}" is not a relation on ${entityName} or its parent classes`);
	}

	/**
	 * Finds the `@ChildEntity` that carries a relation, when the entity is a table inheritance root.
	 * A plain subclass of an entity is not a child entity, and neither is an unrelated class with a relation of the same name.
	 * @param {TApiEntityReference} entity - Entity of the route.
	 * @param {string} relationKey - Relation property name.
	 * @returns {string | undefined} Name of the child entity, or undefined when no loaded child entity carries the relation.
	 */
	private static findDeclaringChildEntity(entity: TApiEntityReference, relationKey: string): string | undefined {
		const storage: TTypeOrmMetadataArgumentsStorage = getMetadataArgsStorage();

		if (!storage.inheritances.some(({ target }: TTypeOrmInheritanceMetadataArguments): boolean => target === (entity as unknown))) {
			return undefined;
		}

		return DatabaseTypeOrmGetChildEntities(entity).find((child: Type<unknown>): boolean => this.getRelationNames(child).includes(relationKey))?.name;
	}

	/**
	 * Lists the relations declared on a class or one of its parent classes.
	 * @param {unknown} target - Class to inspect.
	 * @returns {Array<string>} Relation property names.
	 */
	private static getRelationNames(target: unknown): Array<string> {
		return getMetadataArgsStorage()
			.filterRelations(GetClassHierarchy(target))
			.map(({ propertyName }: TTypeOrmRelationMetadataArguments): string => propertyName);
	}

	/**
	 * Tells whether a configuration value is a plain map.
	 * @param {unknown} value - Configuration value.
	 * @returns {boolean} Whether the value is a non-null, non-array object.
	 */
	private static isObject(value: unknown): value is Record<string, unknown> {
		return value !== null && typeof value === "object" && !Array.isArray(value);
	}
}
