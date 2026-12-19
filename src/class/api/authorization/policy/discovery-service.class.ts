import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiAuthorizationPolicySubscriber, IApiAuthorizationPolicySubscriberProperties, IApiAuthorizationPolicySubscriberRegistration } from "@interface/class/api/authorization/policy/subscriber";

import { ApiAuthorizationPolicyBase } from "@class/api/authorization/policy/base.class";
import { ApiAuthorizationPolicyRegistry } from "@class/api/authorization/policy/registry.class";
import { AUTHORIZATION_POLICY_DECORATOR_CONSTANT } from "@constant/class/authorization";
import { Injectable, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { DiscoveryService } from "@nestjs/core";
import { InstanceWrapper } from "@nestjs/core/internal";
import { DatabaseTypeOrmHydrateUtcDatetime } from "@utility/database/typeorm/hydrate-utc-datetime.utility";
import { LoggerUtility } from "@utility/logger.utility";
import { DataSource } from "typeorm";

const policyDiscoveryLogger: LoggerUtility = LoggerUtility.getLogger("ApiAuthorizationPolicyDiscoveryService");

@Injectable()
export class ApiAuthorizationPolicyDiscoveryService implements OnApplicationShutdown, OnModuleInit {
	private readonly REGISTERED_POLICIES: Set<IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity>>;

	constructor(
		private readonly discoveryService: DiscoveryService,
		private readonly registry: ApiAuthorizationPolicyRegistry,
	) {
		this.REGISTERED_POLICIES = new Set();
	}

	/**
	 * Removes the policy registrations this application made. The registry is one instance shared by every application in the process, so policies of other, still-live applications stay.
	 * Nest closes the HTTP server before this hook, so a request whose connection stays open until its response is still authorized by its policies; `onModuleDestroy` would run too early.
	 * A handler can outlive the server close when its client disconnected or the adapter uses `forceCloseConnections`; its later authorization then finds no policy of this application.
	 * @returns {void}
	 */
	public onApplicationShutdown(): void {
		for (const registration of this.REGISTERED_POLICIES) {
			this.registry.unregisterSubscriber(registration);
		}

		policyDiscoveryLogger.verbose(`Removed ${this.REGISTERED_POLICIES.size} authorization policy registrations.`);
		this.REGISTERED_POLICIES.clear();
	}

	/**
	 * Registers every provider decorated with `@ApiAuthorizationPolicy` in the shared policy registry and remembers each registration for removal on shutdown.
	 * @returns {void}
	 */
	public onModuleInit(): void {
		policyDiscoveryLogger.verbose("Starting authorization policy discovery...");
		const providers: Array<InstanceWrapper> = this.discoveryService.getProviders();

		// A SQLite-family data source hydrates datetime text as UTC from here on, also for reads made before the first library read.
		for (const wrapper of providers) {
			if (wrapper.instance instanceof DataSource) {
				DatabaseTypeOrmHydrateUtcDatetime(wrapper.instance);
			}
		}

		const policyProviders: Array<InstanceWrapper> = providers.filter((wrapper: InstanceWrapper) => Boolean(wrapper.instance && wrapper.metatype && wrapper.instance instanceof ApiAuthorizationPolicyBase && Reflect.hasMetadata(AUTHORIZATION_POLICY_DECORATOR_CONSTANT.METADATA_KEY, wrapper.metatype)));

		for (const wrapper of policyProviders) {
			if (!wrapper.metatype) {
				continue;
			}

			const metadata: unknown = Reflect.getMetadata(AUTHORIZATION_POLICY_DECORATOR_CONSTANT.METADATA_KEY, wrapper.metatype);
			const properties: IApiAuthorizationPolicySubscriberProperties<IApiBaseEntity> | undefined = metadata as IApiAuthorizationPolicySubscriberProperties<IApiBaseEntity> | undefined;

			if (!properties) {
				continue;
			}

			const policyId: string = properties.policyId ?? `${properties.entity.name?.toLowerCase() ?? "unknown"}${AUTHORIZATION_POLICY_DECORATOR_CONSTANT.DEFAULT_POLICY_ID_SUFFIX}`;

			const registration: IApiAuthorizationPolicySubscriberRegistration<IApiBaseEntity> = {
				cache: properties.cache,
				description: properties.description,
				entity: properties.entity,
				policyId,
				priority: properties.priority ?? 0,
				subscriber: wrapper.instance as IApiAuthorizationPolicySubscriber<IApiBaseEntity>,
			};

			this.registry.registerSubscriber(registration);
			this.REGISTERED_POLICIES.add(registration);

			policyDiscoveryLogger.verbose(`Registered authorization policy ${wrapper.name ?? properties.entity.name ?? "UnknownPolicy"} for entity ${properties.entity.name ?? "UnknownEntity"} with priority ${properties.priority ?? 0}`);
		}

		policyDiscoveryLogger.verbose(`Authorization policy discovery finished. Registered ${policyProviders.length} providers.`);
	}
}
