import "reflect-metadata";

import type { IApiAuthorizationPolicySubscriber } from "@interface/class/api/authorization/policy/subscriber/interface";
import type { IApiAuthorizationPolicySubscriberRule } from "@interface/class/api/authorization/policy/subscriber/rule.interface";

import { ApiAuthorizationPolicyRegistry } from "@class/api/authorization/policy/registry.class";
import { AUTHORIZATION_POLICY_DECORATOR_CONSTANT } from "@constant/class/authorization";
import { EApiAuthorizationPrincipalType, EApiPolicyEffect } from "@enum/class/authorization";
import { EApiRouteType } from "@enum/decorator/api/route";
import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";
import { describe, expect, it, vi } from "vitest";

@Entity("policy_entities")
class PolicyEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@Column({ type: "varchar" })
	public name!: string;
}

const PolicySameNameSecondEntity: new () => { id: string; name: string } = ((): new () => { id: string; name: string } => {
	@Entity("policy_same_name_second_entities")
	class PolicyEntity {
		@PrimaryGeneratedColumn("uuid")
		public id!: string;

		@Column({ type: "varchar" })
		public name!: string;
	}

	return PolicyEntity;
})();

describe("ApiAuthorizationPolicyRegistry", () => {
	it("returns undefined when no subscribers are registered", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();

		const policy = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET);

		expect(policy).toBeUndefined();
	});

	it("builds aggregated policy with normalized priorities and context", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();
		const ruleA: IApiAuthorizationPolicySubscriberRule<PolicyEntity, PolicyEntity> = {
			effect: EApiPolicyEffect.ALLOW,
			priority: 0,
		};
		const ruleB: IApiAuthorizationPolicySubscriberRule<PolicyEntity, PolicyEntity> = {
			effect: EApiPolicyEffect.ALLOW,
			priority: 5,
		};

		const onBeforeGetA = vi.fn().mockResolvedValue([ruleA]);
		const onBeforeGetB = vi.fn().mockResolvedValue([ruleB]);
		const subscriberA = {
			onBeforeGet: onBeforeGetA,
		} as IApiAuthorizationPolicySubscriber<PolicyEntity>;
		const subscriberB = {
			onBeforeGet: onBeforeGetB,
		} as IApiAuthorizationPolicySubscriber<PolicyEntity>;

		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-a",
			priority: 1,
			subscriber: subscriberA,
		});
		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-b",
			priority: 10,
			subscriber: subscriberB,
		});

		const policy = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, {
			authenticationRequest: {
				user: {
					id: "user-42",
					roles: ["admin"],
				},
			},
			permissions: ["read"],
			routeType: EApiRouteType.GET,
		});

		expect(policy).toBeDefined();
		expect(policy?.action).toBe(EApiRouteType.GET);
		expect(policy?.entity).toBe(PolicyEntity);
		expect(policy?.policyId).toBe(`${PolicyEntity.name.toLowerCase()}${AUTHORIZATION_POLICY_DECORATOR_CONSTANT.DEFAULT_POLICY_ID_SUFFIX}`);
		expect(policy?.policyIds).toEqual(expect.arrayContaining(["policy-a", "policy-b"]));
		expect(policy?.rules?.[0]?.policyId).toBe("policy-b");
		expect(onBeforeGetA).toHaveBeenCalledTimes(1);
		expect(onBeforeGetB).toHaveBeenCalledTimes(1);

		const context = onBeforeGetA.mock.calls[0]?.[0];
		expect(context.routeType).toBe(EApiRouteType.GET);
		expect(context.principal.id).toBe("user-42");
		expect(context.permissions).toEqual(["read"]);
	});

	it("passes request metadata through to policy hook context", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();
		const allowRule: IApiAuthorizationPolicySubscriberRule<PolicyEntity, PolicyEntity> = {
			effect: EApiPolicyEffect.ALLOW,
		};
		const onBeforeCreate = vi.fn().mockResolvedValue([allowRule]);
		const onBeforeGet = vi.fn().mockResolvedValue([allowRule]);
		const onBeforeGetList = vi.fn().mockResolvedValue([allowRule]);
		const onBeforePartialUpdate = vi.fn().mockResolvedValue([allowRule]);
		const subscriber = {
			onBeforeCreate,
			onBeforeGet,
			onBeforeGetList,
			onBeforePartialUpdate,
		} as IApiAuthorizationPolicySubscriber<PolicyEntity>;

		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-metadata",
			priority: 0,
			subscriber,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.CREATE, {
			authenticationRequest: {
				user: {
					id: "user-42",
				},
			},
			requestMetadata: {
				body: { name: "Created via policy" },
				headers: { "x-trace-id": "trace-create" },
				ip: "127.0.0.1",
			},
			routeType: EApiRouteType.CREATE,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, {
			authenticationRequest: {
				user: {
					id: "user-42",
				},
			},
			requestMetadata: {
				headers: { "x-trace-id": "trace-get" },
				ip: "127.0.0.2",
				parameters: { id: "entity-1" },
			},
			routeType: EApiRouteType.GET,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET_LIST, {
			authenticationRequest: {
				user: {
					id: "user-42",
				},
			},
			requestMetadata: {
				headers: { "x-trace-id": "trace-list" },
				ip: "127.0.0.3",
				query: { limit: 10, page: 1 },
			},
			routeType: EApiRouteType.GET_LIST,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.PARTIAL_UPDATE, {
			authenticationRequest: {
				user: {
					id: "user-42",
				},
			},
			requestMetadata: {
				body: { name: "Updated via policy" },
				headers: { "x-trace-id": "trace-update" },
				ip: "127.0.0.4",
				parameters: { id: "entity-2" },
			},
			routeType: EApiRouteType.PARTIAL_UPDATE,
		});

		expect(onBeforeCreate).toHaveBeenCalledTimes(1);
		expect(onBeforeGet).toHaveBeenCalledTimes(1);
		expect(onBeforeGetList).toHaveBeenCalledTimes(1);
		expect(onBeforePartialUpdate).toHaveBeenCalledTimes(1);

		expect(onBeforeCreate.mock.calls[0]?.[0]).toMatchObject({
			body: { name: "Created via policy" },
			headers: { "x-trace-id": "trace-create" },
			ip: "127.0.0.1",
		});
		expect(onBeforeCreate.mock.calls[0]?.[0]?.DATA).toMatchObject({
			body: { name: "Created via policy" },
			headers: { "x-trace-id": "trace-create" },
			ip: "127.0.0.1",
		});

		expect(onBeforeGet.mock.calls[0]?.[0]).toMatchObject({
			headers: { "x-trace-id": "trace-get" },
			ip: "127.0.0.2",
			parameters: { id: "entity-1" },
		});
		expect(onBeforeGet.mock.calls[0]?.[0]?.DATA).toMatchObject({
			headers: { "x-trace-id": "trace-get" },
			ip: "127.0.0.2",
			parameters: { id: "entity-1" },
		});

		expect(onBeforeGetList.mock.calls[0]?.[0]).toMatchObject({
			headers: { "x-trace-id": "trace-list" },
			ip: "127.0.0.3",
			query: { limit: 10, page: 1 },
		});
		expect(onBeforeGetList.mock.calls[0]?.[0]?.DATA).toMatchObject({
			headers: { "x-trace-id": "trace-list" },
			ip: "127.0.0.3",
			query: { limit: 10, page: 1 },
		});

		expect(onBeforePartialUpdate.mock.calls[0]?.[0]).toMatchObject({
			body: { name: "Updated via policy" },
			headers: { "x-trace-id": "trace-update" },
			ip: "127.0.0.4",
			parameters: { id: "entity-2" },
		});
		expect(onBeforePartialUpdate.mock.calls[0]?.[0]?.DATA).toMatchObject({
			body: { name: "Updated via policy" },
			headers: { "x-trace-id": "trace-update" },
			ip: "127.0.0.4",
			parameters: { id: "entity-2" },
		});
	});

	it("uses a custom principal resolver when build options provide one", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();
		const onBeforeGet = vi.fn().mockResolvedValue([
			{
				effect: EApiPolicyEffect.ALLOW,
			},
		]);
		const principalResolver = {
			resolve: vi.fn().mockResolvedValue({
				attributes: { operatorId: "operator-1" },
				id: "custom-user",
				roles: ["operator-admin"],
				type: EApiAuthorizationPrincipalType.USER,
			}),
		};

		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-custom-resolver",
			priority: 0,
			subscriber: {
				onBeforeGet,
			} as IApiAuthorizationPolicySubscriber<PolicyEntity>,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, {
			authenticationRequest: {
				user: {
					id: "ignored-user",
				},
			},
			permissions: ["admin.item.read"],
			principalResolver,
			routeType: EApiRouteType.GET,
		});

		expect(principalResolver.resolve).toHaveBeenCalledWith(
			{
				id: "ignored-user",
			},
			{
				user: {
					id: "ignored-user",
				},
			},
		);
		expect(onBeforeGet.mock.calls[0]?.[0]?.principal).toMatchObject({
			attributes: { operatorId: "operator-1" },
			id: "custom-user",
			roles: ["operator-admin"],
			type: EApiAuthorizationPrincipalType.USER,
		});
		expect(onBeforeGet.mock.calls[0]?.[0]?.permissions).toEqual(["admin.item.read"]);
	});

	it("caches rules when cache is enabled", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();
		registry.configureCache({ isEnabled: true, ttlMs: 60_000 });

		const onBeforeGet = vi.fn().mockResolvedValue([
			{
				effect: EApiPolicyEffect.ALLOW,
			},
		]);
		const subscriber = { onBeforeGet } as IApiAuthorizationPolicySubscriber<PolicyEntity>;

		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-cache",
			priority: 0,
			subscriber,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });
		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

		expect(onBeforeGet).toHaveBeenCalledTimes(1);
	});

	it("expires cached rules after ttl", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

		const registry = new ApiAuthorizationPolicyRegistry();
		registry.configureCache({ isEnabled: true, ttlMs: 10 });

		const onBeforeGet = vi.fn().mockResolvedValue([
			{
				effect: EApiPolicyEffect.ALLOW,
			},
		]);
		const subscriber = { onBeforeGet } as IApiAuthorizationPolicySubscriber<PolicyEntity>;

		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-ttl",
			priority: 0,
			subscriber,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });
		expect(onBeforeGet).toHaveBeenCalledTimes(1);

		vi.setSystemTime(new Date("2026-01-01T00:00:00.050Z"));

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });
		expect(onBeforeGet).toHaveBeenCalledTimes(2);

		vi.useRealTimers();
	});

	it("invalidates cache when new subscriber is registered", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();
		registry.configureCache({ isEnabled: true, ttlMs: 60_000 });

		const onBeforeGetA = vi.fn().mockResolvedValue([
			{
				effect: EApiPolicyEffect.ALLOW,
			},
		]);
		const subscriberA = { onBeforeGet: onBeforeGetA } as IApiAuthorizationPolicySubscriber<PolicyEntity>;

		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-a",
			priority: 0,
			subscriber: subscriberA,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });
		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

		expect(onBeforeGetA).toHaveBeenCalledTimes(1);

		const onBeforeGetB = vi.fn().mockResolvedValue([
			{
				effect: EApiPolicyEffect.ALLOW,
			},
		]);
		const subscriberB = { onBeforeGet: onBeforeGetB } as IApiAuthorizationPolicySubscriber<PolicyEntity>;

		registry.registerSubscriber({
			entity: PolicyEntity,
			policyId: "policy-b",
			priority: 0,
			subscriber: subscriberB,
		});

		await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

		expect(onBeforeGetA).toHaveBeenCalledTimes(2);
		expect(onBeforeGetB).toHaveBeenCalledTimes(1);
	});

	it("keeps the policies of two entity classes that share one name apart", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();
		registry.configureCache({ isEnabled: true, ttlMs: 60_000 });

		const onBeforeGetFirst = vi.fn().mockResolvedValue([{ effect: EApiPolicyEffect.ALLOW }]);
		const onBeforeGetSecond = vi.fn().mockResolvedValue([{ effect: EApiPolicyEffect.DENY }]);

		registry.registerSubscriber({ entity: PolicyEntity, policyId: "same-name-policy", priority: 0, subscriber: { onBeforeGet: onBeforeGetFirst } as IApiAuthorizationPolicySubscriber<PolicyEntity> });
		registry.registerSubscriber({ entity: PolicySameNameSecondEntity, policyId: "same-name-policy", priority: 0, subscriber: { onBeforeGet: onBeforeGetSecond } as IApiAuthorizationPolicySubscriber<{ id: string; name: string }> });

		const firstPolicy = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });
		const secondPolicy = await registry.buildAggregatedPolicy(PolicySameNameSecondEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

		expect(PolicySameNameSecondEntity.name).toBe(PolicyEntity.name);
		expect(onBeforeGetFirst).toHaveBeenCalledTimes(1);
		expect(onBeforeGetSecond).toHaveBeenCalledTimes(1);
		expect(firstPolicy?.rules.map((rule) => rule.effect)).toEqual([EApiPolicyEffect.ALLOW]);
		expect(secondPolicy?.rules.map((rule) => rule.effect)).toEqual([EApiPolicyEffect.DENY]);
	});

	it("keeps the cached rules of two same-named policy subscriber classes of one entity apart", async () => {
		const registry = new ApiAuthorizationPolicyRegistry();
		registry.configureCache({ isEnabled: true, ttlMs: 60_000 });

		const createSubscriberClass = (onBeforeGet: IApiAuthorizationPolicySubscriber<PolicyEntity>["onBeforeGet"]): new () => IApiAuthorizationPolicySubscriber<PolicyEntity> =>
			class PolicySameNameSubscriber implements IApiAuthorizationPolicySubscriber<PolicyEntity> {
				public readonly onBeforeGet: IApiAuthorizationPolicySubscriber<PolicyEntity>["onBeforeGet"] = onBeforeGet;
			};
		const onBeforeGetAllow = vi.fn().mockResolvedValue([{ effect: EApiPolicyEffect.ALLOW }]);
		const onBeforeGetDeny = vi.fn().mockResolvedValue([{ effect: EApiPolicyEffect.DENY }]);
		const AllowSubscriber = createSubscriberClass(onBeforeGetAllow);
		const DenySubscriber = createSubscriberClass(onBeforeGetDeny);

		registry.registerSubscriber({ entity: PolicyEntity, policyId: "same-name-subscriber-policy", priority: 0, subscriber: new AllowSubscriber() });
		registry.registerSubscriber({ entity: PolicyEntity, policyId: "same-name-subscriber-policy", priority: 0, subscriber: new DenySubscriber() });

		const policy = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

		expect(AllowSubscriber.name).toBe(DenySubscriber.name);
		expect(onBeforeGetAllow).toHaveBeenCalledTimes(1);
		expect(onBeforeGetDeny).toHaveBeenCalledTimes(1);
		expect(policy?.rules.map((rule) => rule.effect).toSorted()).toEqual([EApiPolicyEffect.ALLOW, EApiPolicyEffect.DENY].toSorted());
	});

	it.each([
		["a string", "PolicyEntity", 'the string "PolicyEntity"'],
		["an object with a name", { name: "PolicyEntity" }, "object"],
		["undefined", undefined, "undefined"],
	])("refuses %s instead of answering as if nothing were registered", async (_label: string, argument: unknown, received: string) => {
		const registry = new ApiAuthorizationPolicyRegistry();
		const message = (method: string): TypeError => new TypeError(`ApiAuthorizationPolicyRegistry.${method} expects the entity class, got ${received}. From 5.0.0, pass the class itself.`);

		await expect(registry.buildAggregatedPolicy(argument as never, "read" as never)).rejects.toThrowError(message("buildAggregatedPolicy"));
		expect(() => registry.hasSubscriberForEntity(argument as never)).toThrowError(message("hasSubscriberForEntity"));
	});

	it("still drops every cached policy when invalidated with no entity", () => {
		const registry = new ApiAuthorizationPolicyRegistry();

		expect(() => registry.invalidateCache()).not.toThrowError();
		expect(() => registry.invalidateCache("PolicyEntity" as never)).toThrowError(new TypeError('ApiAuthorizationPolicyRegistry.invalidateCache expects the entity class, got the string "PolicyEntity". From 5.0.0, pass the class itself.'));
	});
	describe("unregisterSubscriber", () => {
		const createSubscriber = (effect: EApiPolicyEffect) => {
			const onBeforeGet = vi.fn().mockResolvedValue([{ effect }]);

			return { onBeforeGet, subscriber: { onBeforeGet } as IApiAuthorizationPolicySubscriber<PolicyEntity> };
		};

		it("removes exactly the given registration and keeps the priority order of the rest", async () => {
			const registry = new ApiAuthorizationPolicyRegistry();
			const low = createSubscriber(EApiPolicyEffect.ALLOW);
			const middle = createSubscriber(EApiPolicyEffect.DENY);
			const high = createSubscriber(EApiPolicyEffect.ALLOW);
			const middleRegistration = { entity: PolicyEntity, policyId: "policy-middle", priority: 5, subscriber: middle.subscriber };

			registry.registerSubscriber({ entity: PolicyEntity, policyId: "policy-low", priority: 1, subscriber: low.subscriber });
			registry.registerSubscriber(middleRegistration);
			registry.registerSubscriber({ entity: PolicyEntity, policyId: "policy-high", priority: 10, subscriber: high.subscriber });

			registry.unregisterSubscriber(middleRegistration);

			const policy = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

			expect(policy?.policyIds).toEqual(["policy-high", "policy-low"]);
			expect(policy?.rules.map((rule) => rule.policyId)).toEqual(["policy-high", "policy-low"]);
			expect(middle.onBeforeGet).not.toHaveBeenCalled();
		});

		it("keeps another registration of the same subscriber and policy id", async () => {
			const registry = new ApiAuthorizationPolicyRegistry();
			const shared = createSubscriber(EApiPolicyEffect.ALLOW);
			const removedRegistration = { entity: PolicyEntity, policyId: "policy-shared", priority: 0, subscriber: shared.subscriber };

			registry.registerSubscriber(removedRegistration);
			registry.registerSubscriber({ entity: PolicyEntity, policyId: "policy-shared", priority: 0, subscriber: shared.subscriber });

			registry.unregisterSubscriber(removedRegistration);

			const policy = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

			expect(policy?.rules).toHaveLength(1);
			expect(shared.onBeforeGet).toHaveBeenCalledTimes(1);
		});

		it("removes the entity when its last registration is removed", async () => {
			const registry = new ApiAuthorizationPolicyRegistry();
			const only = createSubscriber(EApiPolicyEffect.ALLOW);
			const registration = { entity: PolicyEntity, policyId: "policy-only", priority: 0, subscriber: only.subscriber };

			registry.registerSubscriber(registration);
			registry.unregisterSubscriber(registration);

			expect(registry.hasSubscriberForEntity(PolicyEntity)).toBe(false);
			await expect(registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET })).resolves.toBeUndefined();
			expect(only.onBeforeGet).not.toHaveBeenCalled();
		});

		it("removes every registration made with one object that was registered twice", () => {
			const registry = new ApiAuthorizationPolicyRegistry();
			const twice = createSubscriber(EApiPolicyEffect.ALLOW);
			const registration = { entity: PolicyEntity, policyId: "policy-twice", priority: 0, subscriber: twice.subscriber };

			registry.registerSubscriber(registration);
			registry.registerSubscriber(registration);
			registry.unregisterSubscriber(registration);

			expect(registry.hasSubscriberForEntity(PolicyEntity)).toBe(false);
		});

		it("ignores a registration that was never registered or was already removed", async () => {
			const registry = new ApiAuthorizationPolicyRegistry();
			const kept = createSubscriber(EApiPolicyEffect.ALLOW);
			const registration = { entity: PolicyEntity, policyId: "policy-kept", priority: 0, subscriber: kept.subscriber };
			const removedRegistration = { entity: PolicyEntity, policyId: "policy-removed", priority: 0, subscriber: createSubscriber(EApiPolicyEffect.DENY).subscriber };

			registry.registerSubscriber(registration);
			registry.registerSubscriber(removedRegistration);
			registry.unregisterSubscriber(removedRegistration);
			registry.unregisterSubscriber(removedRegistration);
			registry.unregisterSubscriber({ ...registration });

			const policy = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

			expect(policy?.policyIds).toEqual(["policy-kept"]);
		});

		it("drops the removed registration's cached rules and keeps the cached rules of the rest", async () => {
			const registry = new ApiAuthorizationPolicyRegistry();
			registry.configureCache({ isEnabled: true, ttlMs: 60_000 });

			const removed = createSubscriber(EApiPolicyEffect.DENY);
			const kept = createSubscriber(EApiPolicyEffect.ALLOW);
			const removedRegistration = { entity: PolicyEntity, policyId: "policy-removed", priority: 10, subscriber: removed.subscriber };

			registry.registerSubscriber(removedRegistration);
			registry.registerSubscriber({ entity: PolicyEntity, policyId: "policy-kept", priority: 0, subscriber: kept.subscriber });

			const before = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

			registry.unregisterSubscriber(removedRegistration);

			const after = await registry.buildAggregatedPolicy(PolicyEntity, EApiRouteType.GET, { routeType: EApiRouteType.GET });

			expect(before?.policyIds).toEqual(["policy-removed", "policy-kept"]);
			expect(after?.policyIds).toEqual(["policy-kept"]);
			expect(after?.rules.map((rule) => rule.effect)).toEqual([EApiPolicyEffect.ALLOW]);
			expect(removed.onBeforeGet).toHaveBeenCalledTimes(1);
			expect(kept.onBeforeGet).toHaveBeenCalledTimes(1);
		});
	});
});
