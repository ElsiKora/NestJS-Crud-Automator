import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiRouteMetadata } from "@interface/decorator/api/route/metadata";
import type { IApiFunctionSubscriberProperties, IApiRouteSubscriberProperties } from "@interface/decorator/api/subscriber";
import type { InstanceWrapper } from "@nestjs/core/internal";
import type { TMetadataStorageTarget } from "@type/class";

import { CONTROLLER_API_DECORATOR_CONSTANT } from "@constant/decorator/api/controller.constant";
import { METHOD_API_DECORATOR_CONSTANT } from "@constant/decorator/api/method.constant";
import { SERVICE_API_DECORATOR_CONSTANT } from "@constant/decorator/api/service.constant";
import { ApiFunctionReadDeclaredEntities } from "@utility/api/function/read-declared-entities.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { IsEntityConstructor } from "@utility/is/entity/constructor.utility";
import { ResolveMetadataTarget } from "@utility/resolve/metadata-target.utility";
import { ResolveSubscriberController } from "@utility/resolve/subscriber-controller.utility";

interface IObservableCandidate {
	entities: ReadonlySet<unknown>;
	isObservable: boolean;
	name: string;
}

/**
 * Refuses the start of an application that registers a subscriber which can never run, because what it observes is not marked as observable.
 * Without the check such a subscriber is silent: the route answers as if the subscriber did not exist.
 */
export class ApiSubscriberObservableCheck {
	/**
	 * Checks every registered subscriber of the application and names all the silent ones in one error.
	 * A subscriber of an entity without any service or controller in this application is left alone, such as one of a module a worker shares with the API.
	 * @param {object} options - What the application registers.
	 * @param {ReadonlyArray<InstanceWrapper>} options.controllers - Controllers of the application.
	 * @param {ReadonlyArray<{ name: string; properties: IApiFunctionSubscriberProperties<IApiBaseEntity> }>} options.functionSubscribers - Function subscribers with their class names.
	 * @param {ReadonlyArray<InstanceWrapper>} options.providers - Providers of the application.
	 * @param {ReadonlyArray<{ name: string; properties: IApiRouteSubscriberProperties<IApiBaseEntity> }>} options.routeSubscribers - Route subscribers with their class names.
	 * @returns {void}
	 * @throws {Error} When a route subscriber names a controller without `@ApiControllerObservable()`, or no service or controller of the subscriber's entity is observable.
	 */
	public static assert(options: { controllers: ReadonlyArray<InstanceWrapper>; functionSubscribers: ReadonlyArray<{ name: string; properties: IApiFunctionSubscriberProperties<IApiBaseEntity> }>; providers: ReadonlyArray<InstanceWrapper>; routeSubscribers: ReadonlyArray<{ name: string; properties: IApiRouteSubscriberProperties<IApiBaseEntity> }> }): void {
		const problems: Array<string> = [];

		if (options.functionSubscribers.length > 0) {
			const services: ReadonlyArray<IObservableCandidate> = this.readServices(options.providers);

			for (const { name, properties } of options.functionSubscribers) {
				const entity: TMetadataStorageTarget = ResolveMetadataTarget(properties.entity);
				const silent: ReadonlyArray<string> = this.findSilentCandidates(services, entity);

				if (silent.length > 0) {
					problems.push(`Function subscriber "${name}" never runs: no service of entity "${entity.name}" is observable. Add @ApiServiceObservable() to ${this.formatNames(silent)}`);
				}
			}
		}

		if (options.routeSubscribers.length > 0) {
			const controllers: ReadonlyArray<IObservableCandidate> = this.readControllers(options.controllers);

			for (const { name, properties } of options.routeSubscribers) {
				if (properties.controllers?.length) {
					problems.push(...this.checkNamedControllers(name, properties.controllers));

					continue;
				}

				const entity: TMetadataStorageTarget = ResolveMetadataTarget(properties.entity);
				const silent: ReadonlyArray<string> = this.findSilentCandidates(controllers, entity);

				if (silent.length > 0) {
					problems.push(`Route subscriber "${name}" never runs: no controller of entity "${entity.name}" is observable. Add @ApiControllerObservable() to ${this.formatNames(silent)}`);
				}
			}
		}

		if (problems.length > 0) {
			throw ErrorException(problems.join(". "));
		}
	}

	/**
	 * Checks the controllers a route subscriber names itself: each one must be observable, because the subscriber is silent for one that is not.
	 * @param {string} name - Class name of the subscriber.
	 * @param {NonNullable<IApiRouteSubscriberProperties<IApiBaseEntity>["controllers"]>} references - Controllers the subscriber names.
	 * @returns {Array<string>} One message per controller that is not observable or does not resolve.
	 */
	private static checkNamedControllers(name: string, references: NonNullable<IApiRouteSubscriberProperties<IApiBaseEntity>["controllers"]>): Array<string> {
		const problems: Array<string> = [];

		for (const [index, reference] of references.entries()) {
			const controller: unknown = ResolveSubscriberController(reference);

			if (typeof controller !== "function") {
				problems.push(`Route subscriber "${name}" never runs for controllers[${String(index)}], which resolves to no class. Name the controller class, or return it from the factory`);
			} else if (!Reflect.hasMetadata(CONTROLLER_API_DECORATOR_CONSTANT.OBSERVABLE_METADATA_KEY, controller)) {
				problems.push(`Route subscriber "${name}" never runs for controller "${controller.name}", which is not observable. Add @ApiControllerObservable() to "${controller.name}"`);
			}
		}

		return problems;
	}

	/**
	 * Lists the services or controllers of an entity when none of them is observable.
	 * An observable class that declares no entity may run the subscribers of any entity by itself, so nothing is called silent beside one.
	 * @param {ReadonlyArray<IObservableCandidate>} candidates - Services or controllers of the application.
	 * @param {TMetadataStorageTarget} entity - Entity class of the subscriber.
	 * @returns {ReadonlyArray<string>} Their class names, or none when the subscriber can run or the entity has no candidate.
	 */
	private static findSilentCandidates(candidates: ReadonlyArray<IObservableCandidate>, entity: TMetadataStorageTarget): ReadonlyArray<string> {
		if (candidates.some(({ entities, isObservable }: IObservableCandidate): boolean => isObservable && (entities.size === 0 || entities.has(entity)))) {
			return [];
		}

		return [...new Set<string>(candidates.filter(({ entities }: IObservableCandidate): boolean => entities.has(entity)).map(({ name }: IObservableCandidate): string => name))];
	}

	/**
	 * Quotes class names for an error message.
	 * @param {ReadonlyArray<string>} names - Class names.
	 * @returns {string} The quoted names, with "or" between them.
	 */
	private static formatNames(names: ReadonlyArray<string>): string {
		return names.map((name: string): string => `"${name}"`).join(" or ");
	}

	/**
	 * Reads the class of a value Nest holds. The value can be anything the application provides, such as a lazy proxy that throws on access, so a failed read means that there is nothing to check.
	 * @param {unknown} value - Provider instance, or a member of one.
	 * @returns {object | undefined} The class, or undefined for a plain object, an array or a value that cannot be read.
	 */
	private static readClass(value: unknown): object | undefined {
		if (typeof value !== "object" || value === null) {
			return undefined;
		}

		try {
			const constructor: unknown = Reflect.get(value, "constructor");

			return typeof constructor === "function" && constructor !== Object && constructor !== Array ? constructor : undefined;
		} catch {
			return undefined;
		}
	}

	/**
	 * Reads the class of each wrapped instance once. A provider by value or factory is read through its instance, and a request-scoped one through the prototype Nest keeps for it.
	 * @param {ReadonlyArray<InstanceWrapper>} wrappers - Nest wrappers.
	 * @returns {ReadonlySet<TMetadataStorageTarget>} The classes.
	 */
	private static readClasses(wrappers: ReadonlyArray<InstanceWrapper>): ReadonlySet<TMetadataStorageTarget> {
		const classes: Set<TMetadataStorageTarget> = new Set<TMetadataStorageTarget>();

		for (const { instance } of wrappers) {
			const controller: object | undefined = this.readClass(instance);

			if (controller) {
				classes.add(controller as TMetadataStorageTarget);
			}
		}

		return classes;
	}

	/**
	 * Reads which entities each controller serves: the one of `@ApiController` and those of its `@ApiRouteCustom` routes.
	 * @param {ReadonlyArray<InstanceWrapper>} wrappers - Controllers of the application.
	 * @returns {ReadonlyArray<IObservableCandidate>} The controllers.
	 */
	private static readControllers(wrappers: ReadonlyArray<InstanceWrapper>): ReadonlyArray<IObservableCandidate> {
		return [...this.readClasses(wrappers)].map((controller: { name: string; prototype: unknown }): IObservableCandidate => {
			const entities: Set<unknown> = new Set<unknown>();
			const ownEntity: unknown = Reflect.getMetadata(CONTROLLER_API_DECORATOR_CONSTANT.ENTITY_METADATA_KEY, controller);

			if (ownEntity) {
				entities.add(ownEntity);
			}

			for (let current: null | object = controller.prototype as object; current && current !== Object.prototype; current = Object.getPrototypeOf(current) as null | object) {
				for (const key of Reflect.ownKeys(current)) {
					const handler: unknown = Object.getOwnPropertyDescriptor(current, key)?.value;

					if (typeof handler !== "function" || !Reflect.hasMetadata(METHOD_API_DECORATOR_CONSTANT.ROUTE_RUNTIME_PROPERTIES_METADATA_KEY, handler)) {
						continue;
					}

					const metadata: IApiRouteMetadata<IApiBaseEntity> | undefined = Reflect.getMetadata(METHOD_API_DECORATOR_CONSTANT.ROUTE_METADATA_KEY, handler) as IApiRouteMetadata<IApiBaseEntity> | undefined;

					if (metadata?.resource.entity) {
						entities.add(metadata.resource.entity);
					}
				}
			}

			return { entities, isObservable: Reflect.hasMetadata(CONTROLLER_API_DECORATOR_CONSTANT.OBSERVABLE_METADATA_KEY, controller), name: controller.name };
		});
	}

	/**
	 * Lists the class instances a provider holds: itself, or the direct members of an array or a plain object that a factory returns.
	 * @param {unknown} provided - What Nest holds for the provider.
	 * @returns {ReadonlyArray<object>} The instances.
	 */
	private static readInstances(provided: unknown): ReadonlyArray<object> {
		if (typeof provided !== "object" || provided === null) {
			return [];
		}

		if (this.readClass(provided)) {
			return [provided];
		}

		const instances: Array<object> = [];

		try {
			for (const key of Object.keys(provided)) {
				const member: unknown = Object.getOwnPropertyDescriptor(provided, key)?.value;

				if (this.readClass(member)) {
					instances.push(member as object);
				}
			}
		} catch {
			return [];
		}

		return instances;
	}

	/**
	 * Reads the entity class of the repository a service holds as a property of its own. `target` is a plain property of a TypeORM repository, while `metadata` throws before its DataSource is ready.
	 * @param {object} service - Service instance.
	 * @returns {unknown} The entity class, or undefined when the service holds no readable repository.
	 */
	private static readRepositoryTarget(service: object): unknown {
		try {
			const repository: unknown = Object.getOwnPropertyDescriptor(service, "repository")?.value;

			return typeof repository === "object" && repository !== null ? Reflect.get(repository, "target") : undefined;
		} catch {
			return undefined;
		}
	}

	/**
	 * Reads which entities the functions of each provider handle, as `@ApiService` and the `@ApiFunction*` decorators declare them.
	 * An observable service also counts for the entity of its repository, which the function subscribers are looked up by at run time and which a subclass can narrow.
	 * It counts by its class token too, when a test replaces it or a factory builds it per request, so Nest holds no instance of it at startup.
	 * @param {ReadonlyArray<InstanceWrapper>} wrappers - Providers of the application.
	 * @returns {ReadonlyArray<IObservableCandidate>} The services, without the providers that are neither observable nor declare an entity.
	 */
	private static readServices(wrappers: ReadonlyArray<InstanceWrapper>): ReadonlyArray<IObservableCandidate> {
		const candidates: Array<IObservableCandidate> = [];

		const add = (service: object, instance?: object): void => {
			const entities: Set<unknown> = new Set<unknown>(ApiFunctionReadDeclaredEntities(service));
			const isObservable: boolean = Reflect.hasMetadata(SERVICE_API_DECORATOR_CONSTANT.OBSERVABLE_METADATA_KEY, service);

			if (isObservable && instance && entities.size > 0) {
				const repositoryTarget: unknown = this.readRepositoryTarget(instance);

				if (IsEntityConstructor(repositoryTarget)) {
					entities.add(repositoryTarget);
				}
			}

			if (isObservable || (instance && entities.size > 0)) {
				candidates.push({ entities, isObservable, name: String(Reflect.get(service, "name")) });
			}
		};

		for (const wrapper of wrappers) {
			for (const instance of this.readInstances(wrapper.instance)) {
				const service: object | undefined = this.readClass(instance);

				if (service) {
					add(service, instance);
				}
			}

			if (typeof wrapper.token === "function") {
				add(wrapper.token);
			}
		}

		return candidates;
	}
}
