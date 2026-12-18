import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";

import type { IApiAuthenticationRequest, IApiAuthorizationDecision, IApiAuthorizationRequestMetadata } from "../../src/index";

import { Controller, HttpStatus, Inject, Injectable, Req, RequestMethod } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, PrimaryColumn, Repository } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
	ApiAuthorizationBootstrapValidationService,
	ApiAuthorizationModule,
	ApiAuthorizationRuntime,
	ApiController,
	ApiControllerSecurable,
	ApiPropertyDescribe,
	ApiRouteCustom,
	ApiService,
	ApiServiceBase,
	ApiSubscriberModule,
	AuthorizationDecisionResolveFromRequest,
	AuthorizationRequestMetadataResolveFromRequest,
	EApiAuthorizationDecisionType,
	EApiAuthorizationMode,
	EApiAuthorizationPrincipalType,
	EApiPolicyEffect,
	EApiPropertyDescribeType,
	EApiPropertyStringType,
	EApiRouteType,
} from "../../src/index";

interface IE2eMetadataAnswer {
	effects: Array<string>;
	headers?: Record<string, string>;
	isFrozen: boolean;
	isMetadataPresent: boolean;
	isSameObjectEvaluated: boolean;
	time?: string;
}

@Entity("authorization_request_metadata_items")
class MetadataItemEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "metadataItemId", exampleValue: "row-1", format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING })
	public id!: string;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe({ description: "metadataItemName", exampleValue: "Name", format: EApiPropertyStringType.STRING, maxLength: 100, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING })
	public name!: string;
}

@Injectable()
@ApiService({ entity: MetadataItemEntity })
class MetadataItemService extends ApiServiceBase<MetadataItemEntity> {
	@InjectRepository(MetadataItemEntity)
	public readonly repository!: Repository<MetadataItemEntity>;
}

const DISABLED = { generation: { isEnabled: false } } as const;

// Every request metadata object the runtime evaluated, in order.
const evaluatedMetadata: Array<IApiAuthorizationRequestMetadata<MetadataItemEntity>> = [];

/**
 * Builds an allow decision.
 * @returns {IApiAuthorizationDecision<MetadataItemEntity>} The decision.
 */
function allowDecision(): IApiAuthorizationDecision<MetadataItemEntity> {
	return {
		action: "test",
		appliedRules: [],
		effect: EApiPolicyEffect.ALLOW,
		mode: EApiAuthorizationMode.HOOKS,
		permissions: [],
		policyId: "test",
		policyIds: [],
		principal: { attributes: {}, id: "test", roles: [], type: EApiAuthorizationPrincipalType.USER },
		resourceType: "MetadataItemEntity",
		trace: { decisionType: EApiAuthorizationDecisionType.EXPLICIT_ALLOW, mode: EApiAuthorizationMode.HOOKS },
		transforms: [],
	};
}

@ApiControllerSecurable()
@ApiController<MetadataItemEntity>({
	authorization: { defaultMode: EApiAuthorizationMode.HOOKS },
	entity: MetadataItemEntity,
	path: "metadata-items",
	routes: {
		[EApiRouteType.CREATE]: DISABLED,
		[EApiRouteType.DELETE]: DISABLED,
		[EApiRouteType.GET]: DISABLED,
		[EApiRouteType.GET_LIST]: DISABLED,
		[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
		[EApiRouteType.UPDATE]: DISABLED,
	},
})
class MetadataItemController {
	@Inject(MetadataItemService)
	public readonly service!: MetadataItemService;

	public constructor(@Inject(ApiAuthorizationRuntime) private readonly runtime: ApiAuthorizationRuntime) {}

	@ApiRouteCustom<MetadataItemEntity>({ resource: { action: "custom.publish", entity: MetadataItemEntity }, response: { status: HttpStatus.OK, type: undefined }, route: { method: RequestMethod.POST, path: "publish" } } as never)
	public async publish(@Req() request: IApiAuthenticationRequest): Promise<IE2eMetadataAnswer> {
		const metadata: Readonly<IApiAuthorizationRequestMetadata<MetadataItemEntity>> | undefined = AuthorizationRequestMetadataResolveFromRequest<MetadataItemEntity>(request);
		const firstDecision: IApiAuthorizationDecision<MetadataItemEntity> | undefined = AuthorizationDecisionResolveFromRequest<MetadataItemEntity>(request);
		// A second evaluation in the same request, for another action, with the same headers filter and captured time.
		const secondDecision: IApiAuthorizationDecision<MetadataItemEntity> = await this.runtime.evaluate<MetadataItemEntity>({
			action: "custom.publish.audit",
			authenticationRequest: request,
			authorization: { defaultMode: EApiAuthorizationMode.HOOKS },
			entity: MetadataItemEntity,
			requestMetadata: metadata as IApiAuthorizationRequestMetadata<MetadataItemEntity>,
		});

		return {
			effects: [String(firstDecision?.effect), String(secondDecision.effect)],
			headers: metadata?.headers,
			isFrozen: Object.isFrozen(metadata) && Object.isFrozen(metadata?.headers),
			isMetadataPresent: metadata !== undefined,
			isSameObjectEvaluated: evaluatedMetadata.length === 2 && evaluatedMetadata[0] === metadata && evaluatedMetadata[1] === metadata,
			time: metadata?.time?.toISOString(),
		};
	}
}

@Controller("unguarded-items")
class UnguardedItemController {
	@ApiRouteCustom<MetadataItemEntity>({ resource: { action: "custom.unguarded", entity: MetadataItemEntity }, response: { status: HttpStatus.OK, type: undefined }, route: { method: RequestMethod.POST, path: "read" } } as never)
	public read(@Req() request: IApiAuthenticationRequest): { isMetadataPresent: boolean } {
		return { isMetadataPresent: AuthorizationRequestMetadataResolveFromRequest(request) !== undefined };
	}
}

describe("AuthorizationRequestMetadataResolveFromRequest on a custom route (E2E)", () => {
	let application: INestApplication;

	beforeAll(async () => {
		const moduleReference: TestingModule = await Test.createTestingModule({
			controllers: [MetadataItemController, UnguardedItemController],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: [MetadataItemEntity], logging: false, synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([MetadataItemEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [MetadataItemService],
		})
			.overrideProvider(ApiAuthorizationBootstrapValidationService)
			.useValue({})
			.overrideProvider(ApiAuthorizationRuntime)
			.useValue({
				evaluate: async (options: { requestMetadata: IApiAuthorizationRequestMetadata<MetadataItemEntity> }): Promise<IApiAuthorizationDecision<MetadataItemEntity>> => {
					evaluatedMetadata.push(options.requestMetadata);

					return await Promise.resolve(allowDecision());
				},
			})
			.compile();

		application = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		await application.init();
		await application.listen(0, "127.0.0.1");
	});

	beforeEach(() => {
		evaluatedMetadata.length = 0;
	});

	afterAll(async () => {
		await application.close();
	});

	it("reads back the exact frozen metadata the guard evaluated, so a second evaluation sees the same headers and time", async () => {
		const before: number = Date.now();
		const response: Response = await fetch(`${await application.getUrl()}/metadata-items/publish`, { headers: { "x-tenant-id": "tenant-1" }, method: "POST" });
		const answer: IE2eMetadataAnswer = (await response.json()) as IE2eMetadataAnswer;

		expect(response.status).toBe(HttpStatus.OK);
		expect(answer.isMetadataPresent).toBe(true);
		expect(answer.isSameObjectEvaluated).toBe(true);
		expect(answer.isFrozen).toBe(true);
		expect(answer.effects).toEqual([EApiPolicyEffect.ALLOW, EApiPolicyEffect.ALLOW]);
		expect(answer.headers?.["x-tenant-id"]).toBe("tenant-1");
		expect(Date.parse(answer.time ?? "")).toBeGreaterThanOrEqual(before - 1000);
		expect(answer.time).toBe(evaluatedMetadata[0]?.time?.toISOString());
	});

	it("gives each request its own metadata", async () => {
		await fetch(`${await application.getUrl()}/metadata-items/publish`, { headers: { "x-tenant-id": "tenant-1" }, method: "POST" });
		const first: IApiAuthorizationRequestMetadata<MetadataItemEntity> | undefined = evaluatedMetadata[0];

		evaluatedMetadata.length = 0;
		await fetch(`${await application.getUrl()}/metadata-items/publish`, { headers: { "x-tenant-id": "tenant-2" }, method: "POST" });

		expect(evaluatedMetadata[0]).not.toBe(first);
		expect(evaluatedMetadata[0]?.headers?.["x-tenant-id"]).toBe("tenant-2");
	});

	it("returns undefined on a route no authorization guard ran on", async () => {
		const response: Response = await fetch(`${await application.getUrl()}/unguarded-items/read`, { method: "POST" });

		expect(response.status).toBe(HttpStatus.OK);
		await expect(response.json()).resolves.toEqual({ isMetadataPresent: false });
		expect(evaluatedMetadata).toEqual([]);
	});
});
