import "reflect-metadata";

import type { INestApplication, INestApplicationContext } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, PrimaryColumn, Repository } from "typeorm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiAuthorizationModule, ApiAuthorizationPolicy, ApiAuthorizationPolicyBase, apiAuthorizationPolicyRegistry, ApiController, ApiControllerSecurable, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiAuthorizationMode, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

const APPLICATION_NAME_TOKEN = "POLICY_SHUTDOWN_APPLICATION_NAME";
const DENYING_APPLICATION = "denying";
const LIST_PATH = "/policy-shutdown-items?limit=10&page=1";

const decidingApplications: Array<string> = [];

@Entity("policy_shutdown_items")
class PolicyShutdownItemEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "policyShutdownItemId", exampleValue: "row-1", format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING })
	public id!: string;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe({ description: "policyShutdownItemName", exampleValue: "Name", format: EApiPropertyStringType.STRING, maxLength: 100, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING })
	public name!: string;
}

@Injectable()
@ApiService({ entity: PolicyShutdownItemEntity })
class PolicyShutdownItemService extends ApiServiceBase<PolicyShutdownItemEntity> {
	@InjectRepository(PolicyShutdownItemEntity)
	public readonly repository!: Repository<PolicyShutdownItemEntity>;
}

const DISABLED = { generation: { isEnabled: false } } as const;

@ApiControllerSecurable()
@ApiController<PolicyShutdownItemEntity>({
	authorization: { defaultMode: EApiAuthorizationMode.HOOKS },
	entity: PolicyShutdownItemEntity,
	path: "policy-shutdown-items",
	routes: {
		[EApiRouteType.CREATE]: DISABLED,
		[EApiRouteType.DELETE]: DISABLED,
		[EApiRouteType.GET]: DISABLED,
		[EApiRouteType.GET_LIST]: {},
		[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
		[EApiRouteType.UPDATE]: DISABLED,
	},
})
class PolicyShutdownItemController {
	@Inject(PolicyShutdownItemService)
	public readonly service!: PolicyShutdownItemService;
}

/**
 * One policy class, one instance per application: the application named "denying" denies the list, every other application allows it.
 */
@Injectable()
@ApiAuthorizationPolicy({ entity: PolicyShutdownItemEntity })
class PolicyShutdownItemPolicy extends ApiAuthorizationPolicyBase<PolicyShutdownItemEntity> {
	@Inject(APPLICATION_NAME_TOKEN)
	private readonly applicationName!: string;

	public onBeforeGetList() {
		decidingApplications.push(this.applicationName);

		return this.applicationName === DENYING_APPLICATION ? this.deny() : this.allow();
	}
}

describe("Authorization policies on application shutdown (E2E)", () => {
	const openContexts: Set<INestApplicationContext> = new Set();

	/**
	 * Compiles one application module with its own policy instance.
	 * @param {string} applicationName - Name the policy instance reports and decides by.
	 * @returns {Promise<TestingModule>} The compiled module.
	 */
	async function compileModule(applicationName: string): Promise<TestingModule> {
		return await Test.createTestingModule({
			controllers: [PolicyShutdownItemController],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", entities: [PolicyShutdownItemEntity], logging: false, synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([PolicyShutdownItemEntity]), ApiAuthorizationModule, ApiSubscriberModule],
			providers: [{ provide: APPLICATION_NAME_TOKEN, useValue: applicationName }, PolicyShutdownItemService, PolicyShutdownItemPolicy],
		}).compile();
	}

	/**
	 * Boots one application on the Fastify adapter.
	 * @param {string} applicationName - Name the policy instance reports and decides by.
	 * @returns {Promise<INestApplication>} The initialized application.
	 */
	async function createApplication(applicationName: string): Promise<INestApplication> {
		const application: INestApplication = (await compileModule(applicationName)).createNestApplication(new FastifyAdapter(), { logger: false });

		openContexts.add(application);
		await application.init();
		await application.getHttpAdapter().getInstance().ready();

		return application;
	}

	/**
	 * Closes an application or context and forgets it.
	 * @param {INestApplicationContext} context - Application or context to close.
	 * @returns {Promise<void>}
	 */
	async function closeContext(context: INestApplicationContext): Promise<void> {
		openContexts.delete(context);
		await context.close();
	}

	/**
	 * Requests the secured list route of an application.
	 * @param {INestApplication} application - Initialized application.
	 * @returns {Promise<number>} The response status.
	 */
	async function requestList(application: INestApplication): Promise<number> {
		const response = await application.getHttpAdapter().getInstance().inject({ method: "GET", url: LIST_PATH });

		return response.statusCode as number;
	}

	beforeEach(() => {
		decidingApplications.length = 0;
	});

	afterEach(async () => {
		await Promise.all([...openContexts].map(async (context: INestApplicationContext) => await closeContext(context)));
		vi.restoreAllMocks();
	});

	it("lets only the second application's policy decide after the first application closed", async () => {
		const clearSpy = vi.spyOn(apiAuthorizationPolicyRegistry, "clear");
		const firstApplication: INestApplication = await createApplication(DENYING_APPLICATION);

		expect(await requestList(firstApplication)).toBe(HttpStatus.FORBIDDEN);
		expect(decidingApplications).toEqual([DENYING_APPLICATION]);

		await closeContext(firstApplication);

		expect(apiAuthorizationPolicyRegistry.hasSubscriberForEntity(PolicyShutdownItemEntity)).toBe(false);

		decidingApplications.length = 0;

		const secondApplication: INestApplication = await createApplication("allowing");

		expect(await requestList(secondApplication)).toBe(HttpStatus.OK);
		expect(decidingApplications).toEqual(["allowing"]);
		expect(clearSpy).not.toHaveBeenCalled();
	});

	it("keeps the policy of another live application when one application closes", async () => {
		const clearSpy = vi.spyOn(apiAuthorizationPolicyRegistry, "clear");
		const closingApplication: INestApplication = await createApplication(DENYING_APPLICATION);
		const remainingApplication: INestApplication = await createApplication("remaining");

		await closeContext(closingApplication);

		expect(apiAuthorizationPolicyRegistry.hasSubscriberForEntity(PolicyShutdownItemEntity)).toBe(true);
		expect(await requestList(remainingApplication)).toBe(HttpStatus.OK);
		expect(decidingApplications).toEqual(["remaining"]);
		expect(clearSpy).not.toHaveBeenCalled();
	});

	it("tolerates a repeated close and keeps the other application's policy", async () => {
		const closingApplication: INestApplication = await createApplication(DENYING_APPLICATION);
		const remainingApplication: INestApplication = await createApplication("remaining");

		await closeContext(closingApplication);
		await closeContext(closingApplication);

		expect(await requestList(remainingApplication)).toBe(HttpStatus.OK);
		expect(decidingApplications).toEqual(["remaining"]);
	});

	it("removes the policies when a standalone application context closes", async () => {
		const moduleReference: TestingModule = await compileModule("standalone");

		openContexts.add(moduleReference);
		await moduleReference.init();

		expect(apiAuthorizationPolicyRegistry.hasSubscriberForEntity(PolicyShutdownItemEntity)).toBe(true);

		await closeContext(moduleReference);

		expect(apiAuthorizationPolicyRegistry.hasSubscriberForEntity(PolicyShutdownItemEntity)).toBe(false);
	});
});
