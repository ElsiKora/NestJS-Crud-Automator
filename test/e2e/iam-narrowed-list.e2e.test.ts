import "reflect-metadata";

import type { CallHandler, ExecutionContext, INestApplication, NestInterceptor } from "@nestjs/common";
import type { Observable } from "rxjs";
import type { IApiAuthenticationRequest, IApiAuthorizationPrincipal, IApiAuthorizationScope, IApiPolicyDocumentRecord, IApiPolicyStatement, TApiSubscriberRouteAfterGetListContext } from "../../src/index";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, PrimaryColumn, Repository } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
	ApiAuthorizationModule,
	ApiAuthorizationSimulator,
	ApiController,
	ApiControllerObservable,
	ApiControllerSecurable,
	ApiPropertyDescribe,
	ApiRouteSubscriber,
	ApiRouteSubscriberBase,
	ApiService,
	ApiServiceBase,
	ApiSubscriberModule,
	AuthorizationDecisionResolveFromRequest,
	AuthorizationResolveDefaultPrincipal,
	EApiAuthenticationType,
	EApiAuthorizationMode,
	EApiAuthorizationPrincipalType,
	EApiPolicyEffect,
	EApiPolicySourceType,
	EApiPropertyDescribeType,
	EApiPropertyStringType,
	EApiRouteType,
} from "../../src/index";

const NAMESPACE: string = "narrowed:item";
const USER: Record<string, unknown> = { id: "admin-1" };
const PRINCIPAL: IApiAuthorizationPrincipal = AuthorizationResolveDefaultPrincipal(USER);

const describeText = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "a", format: EApiPropertyStringType.STRING, maxLength: 36, minLength: 0, pattern: "/^.*$/", type: EApiPropertyDescribeType.STRING });

@Entity("e2e_iam_narrowed_items")
class E2eIamNarrowedItemEntity {
	@PrimaryColumn({ length: 36, type: "varchar" })
	@describeText("id")
	public id!: string;

	@Column({ length: 36, type: "varchar" })
	@describeText("status")
	public status!: string;
}

/**
 * Authenticates every request as the one test administrator.
 */
@Injectable()
class E2eIamNarrowedGuard {
	public canActivate(context: ExecutionContext): boolean {
		context.switchToHttp().getRequest<{ user?: unknown }>().user = USER;

		return true;
	}
}

/**
 * Tells the client in a header whether the policy put a condition on the rows, as the authorization guide shows.
 */
@Injectable()
class E2eIamNarrowedInterceptor implements NestInterceptor {
	public intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const request: IApiAuthenticationRequest = context.switchToHttp().getRequest<IApiAuthenticationRequest>();
		const hasRowCondition: boolean = AuthorizationDecisionResolveFromRequest<E2eIamNarrowedItemEntity>(request)?.scope?.where !== undefined;

		context.switchToHttp().getResponse<{ header: (name: string, value: string) => void }>().header("x-has-row-condition", String(hasRowCondition));

		return next.handle();
	}
}

const AUTHORIZATION = {
	defaultMode: EApiAuthorizationMode.IAM,
	policyNamespace: NAMESPACE,
	resourceDefinition: {
		entity: E2eIamNarrowedItemEntity,
		fields: [
			{ isFilterable: true, path: "resource.id", queryPath: "id" },
			{ isFilterable: true, path: "resource.status", queryPath: "status" },
		],
		namespace: NAMESPACE,
		resourcePath: `${NAMESPACE}/{id}`,
		resourceType: NAMESPACE,
	},
};

@Injectable()
@ApiService({ entity: E2eIamNarrowedItemEntity })
class E2eIamNarrowedItemService extends ApiServiceBase<E2eIamNarrowedItemEntity> {
	@InjectRepository(E2eIamNarrowedItemEntity)
	public readonly repository!: Repository<E2eIamNarrowedItemEntity>;
}

@ApiControllerObservable()
@ApiControllerSecurable()
@ApiController<E2eIamNarrowedItemEntity>({
	authorization: AUTHORIZATION as never,
	entity: E2eIamNarrowedItemEntity,
	name: "E2eIamNarrowedItems",
	path: "iam-narrowed/items",
	routes: {
		[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
		[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
		[EApiRouteType.GET]: { generation: { isEnabled: false } },
		[EApiRouteType.GET_LIST]: { execution: { interceptors: [E2eIamNarrowedInterceptor] }, security: { authentication: { guard: E2eIamNarrowedGuard, type: EApiAuthenticationType.USER } } },
		[EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } },
		[EApiRouteType.UPDATE]: { generation: { isEnabled: false } },
	} as never,
})
class E2eIamNarrowedItemController {
	@Inject(E2eIamNarrowedItemService)
	public readonly service!: E2eIamNarrowedItemService;
}

const subscriberScopes: Array<IApiAuthorizationScope<E2eIamNarrowedItemEntity> | undefined> = [];

@ApiRouteSubscriber<E2eIamNarrowedItemEntity>({ entity: E2eIamNarrowedItemEntity, routes: [EApiRouteType.GET_LIST] })
@Injectable()
class E2eIamNarrowedSubscriber extends ApiRouteSubscriberBase<E2eIamNarrowedItemEntity> {
	public async onAfterGetList(context: TApiSubscriberRouteAfterGetListContext<E2eIamNarrowedItemEntity>): Promise<TApiSubscriberRouteAfterGetListContext<E2eIamNarrowedItemEntity>["result"]> {
		subscriberScopes.push(context.DATA.authorizationDecision?.scope);

		return await Promise.resolve(context.result);
	}
}

const ROWS: Array<E2eIamNarrowedItemEntity> = [
	{ id: "item-1", status: "active" },
	{ id: "item-2", status: "active" },
	{ id: "item-3", status: "hidden" },
];

const allow = (statement: Partial<IApiPolicyStatement> = { Resource: [`${NAMESPACE}/*`] }): IApiPolicyStatement => ({ Action: [`${NAMESPACE}:*`], Effect: EApiPolicyEffect.ALLOW, ...statement }) as IApiPolicyStatement;
const deny = (statement: Partial<IApiPolicyStatement>): IApiPolicyStatement => ({ Action: [`${NAMESPACE}:*`], Effect: EApiPolicyEffect.DENY, ...statement }) as IApiPolicyStatement;

const NARROWING_CASES: Array<[string, Array<IApiPolicyStatement>, Array<string>]> = [
	["a Deny of one id", [allow(), deny({ Resource: [`${NAMESPACE}/item-3`] })], ["item-1", "item-2"]],
	["a Deny by a condition on a declared field", [allow(), deny({ Condition: { StringEquals: { "resource.status": "hidden" } }, Resource: [`${NAMESPACE}/*`] })], ["item-1", "item-2"]],
	["a Deny NotResource", [allow(), deny({ NotResource: [`${NAMESPACE}/item-1`] })], ["item-1"]],
	["an Allow NotResource", [allow({ NotResource: [`${NAMESPACE}/item-3`] })], ["item-1", "item-2"]],
	["an Allow StringNotEquals", [allow({ Condition: { StringNotEquals: { "resource.status": "hidden" } }, Resource: [`${NAMESPACE}/*`] })], ["item-1", "item-2"]],
	["a Deny of a row that does not exist yet", [allow(), deny({ Resource: [`${NAMESPACE}/item-9`] })], ["item-1", "item-2", "item-3"]],
];

const FULL_CASES: Array<[string, Array<IApiPolicyStatement>]> = [
	["an Allow of every row", [allow()]],
	["an Allow of every row beside a narrower Allow", [allow({ Resource: [`${NAMESPACE}/item-1`] }), allow()]],
];

const REFUSING_CASES: Array<[string, Array<IApiPolicyStatement>]> = [
	["a Deny without a condition on the row", [allow(), deny({ Resource: [`${NAMESPACE}/*`] })]],
	["a Deny that keeps no row", [allow(), deny({ NotResource: ["narrowed:other/*"] })]],
];

describe("a policy that narrows a list and the decision that tells it (E2E)", () => {
	let app: INestApplication;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ headers: Record<string, unknown>; json: () => unknown; statusCode: number }> };
	let statements: ReadonlyArray<IApiPolicyStatement> = [];

	const list = async (caseStatements: Array<IApiPolicyStatement>): Promise<Awaited<ReturnType<typeof fastify.inject>>> => {
		statements = caseStatements;
		subscriberScopes.length = 0;

		return await fastify.inject({ method: "GET", url: "/iam-narrowed/items?limit=50&page=1" });
	};

	const simulateScope = async (): Promise<IApiAuthorizationScope<E2eIamNarrowedItemEntity> | undefined> => (await app.get(ApiAuthorizationSimulator).evaluate({ action: EApiRouteType.GET_LIST, authorization: AUTHORIZATION as never, entity: E2eIamNarrowedItemEntity as never, principal: PRINCIPAL, routeType: EApiRouteType.GET_LIST })).scope as never;

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [E2eIamNarrowedItemController],
			imports: [
				TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: [E2eIamNarrowedItemEntity], synchronize: true, type: "better-sqlite3" }),
				TypeOrmModule.forFeature([E2eIamNarrowedItemEntity]),
				ApiSubscriberModule,
				ApiAuthorizationModule.forRoot({
					iam: {
						attachmentSources: [{ getAttachments: async () => await Promise.resolve({ attachments: [{ policyId: "narrowed-policy", principalId: PRINCIPAL.id, principalType: EApiAuthorizationPrincipalType.USER }], boundaries: [] }) }],
						documentSources: [{ getDocumentsByIds: async (): Promise<ReadonlyArray<IApiPolicyDocumentRecord>> => await Promise.resolve([{ document: { Statement: statements, Version: "2012-10-17" }, id: "narrowed-policy", namespace: NAMESPACE, sourceType: EApiPolicySourceType.DATABASE, version: "1" }]) }],
					},
					principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user as never) },
				} as never),
			],
			providers: [E2eIamNarrowedItemService, E2eIamNarrowedGuard, E2eIamNarrowedInterceptor, E2eIamNarrowedSubscriber],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();
		await app.get(E2eIamNarrowedItemService).repository.save(ROWS);
	});

	afterAll(async () => {
		await app.close();
	});

	it.each(NARROWING_CASES)("answers 200 with fewer rows and a scope for %s", async (_name: string, caseStatements: Array<IApiPolicyStatement>, kept: Array<string>) => {
		const response = await list(caseStatements);
		const body = response.json() as { items: Array<{ id: string }>; totalCount: number };

		expect(response.statusCode).toBe(HttpStatus.OK);
		expect(body.items.map((item: { id: string }): string => item.id).sort()).toEqual(kept);
		expect(body.totalCount).toBe(kept.length);
		expect(response.headers["x-has-row-condition"]).toBe("true");
		expect(subscriberScopes).toHaveLength(1);
		expect(subscriberScopes[0]?.where).toBeDefined();
		expect((await simulateScope())?.where).toBeDefined();
	});

	it.each(FULL_CASES)("answers every row without a scope for %s", async (_name: string, caseStatements: Array<IApiPolicyStatement>) => {
		const response = await list(caseStatements);

		expect(response.statusCode).toBe(HttpStatus.OK);
		expect((response.json() as { totalCount: number }).totalCount).toBe(ROWS.length);
		expect(response.headers["x-has-row-condition"]).toBe("false");
		expect(subscriberScopes).toEqual([undefined]);
		expect(await simulateScope()).toBeUndefined();
	});

	it.each(REFUSING_CASES)("refuses the whole list for %s", async (_name: string, caseStatements: Array<IApiPolicyStatement>) => {
		expect((await list(caseStatements)).statusCode).toBe(HttpStatus.FORBIDDEN);
		expect(subscriberScopes).toEqual([]);
	});
});
