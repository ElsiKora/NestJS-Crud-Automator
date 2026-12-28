import "reflect-metadata";

import type { INestApplication, Type } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { Repository } from "typeorm";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { ApiProperty, DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { getRepositoryToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Expose, Type as TransformType } from "class-transformer";
import { Column, Entity, ManyToOne, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiControllerGetListQueryFilterMissingBehavior, EApiControllerGetListQueryUnlistedFields, EApiControllerRelationReferenceShape, EApiControllerRequestTarget, EApiDtoType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType, EFilterOperation, EFilterOrderDirection } from "../../src/index";

const DISABLED = { generation: { isEnabled: false } } as const;
const PROVIDER_ALPHA: string = "a0000000-0000-4000-8000-000000000001";
const PROVIDER_BETA: string = "a0000000-0000-4000-8000-000000000002";
const STUDIO_NORTH: string = "c0000000-0000-4000-8000-000000000001";
const STUDIO_SOUTH: string = "c0000000-0000-4000-8000-000000000002";
const REQUIRED = { allowedOperations: [EFilterOperation.EQ], isEnabled: true, missingBehavior: EApiControllerGetListQueryFilterMissingBehavior.REJECT } as const;

const describeName = (): PropertyDecorator => ApiPropertyDescribe({ description: "name", exampleValue: "alpha", format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^[a-z]+$/", type: EApiPropertyDescribeType.STRING });

@Entity("rf_hidden_hop_studios")
class HiddenHopStudioEntity {
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@Column({ type: "varchar" })
	@describeName()
	public name!: string;
}

@Entity("rf_hidden_hop_providers")
class HiddenHopProviderEntity {
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@Column({ type: "varchar" })
	@describeName()
	public name!: string;

	@ApiPropertyDescribe({ description: "studio", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => HiddenHopStudioEntity)
	public studio!: HiddenHopStudioEntity;
}

// Core's game: its provider is no part of any generated DTO, but the list filters by it.
@Entity("rf_hidden_hop_games")
class HiddenHopGameEntity {
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@Column({ type: "varchar" })
	@describeName()
	public name!: string;

	@ApiPropertyDescribe({ description: "provider", isAutoDtoEnabled: false, type: EApiPropertyDescribeType.RELATION } as never)
	@ManyToOne(() => HiddenHopProviderEntity)
	public provider!: HiddenHopProviderEntity;

	// Core's house pattern: the list publishes this relation as its { id } reference.
	@ApiPropertyDescribe({ description: "publisher", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => HiddenHopProviderEntity)
	public publisher!: HiddenHopProviderEntity;
}

const ENTITIES: Array<Type<unknown>> = [HiddenHopGameEntity, HiddenHopProviderEntity, HiddenHopStudioEntity];

class HiddenHopItemDto {
	@ApiProperty({ type: String })
	@Expose()
	public id!: string;

	@ApiProperty({ type: String })
	@Expose()
	public name!: string;
}

// A manual list response that leaves the publisher out.
class HiddenHopListDto {
	@ApiProperty({ type: Boolean })
	@Expose()
	public isTotalCountExact!: boolean;

	@ApiProperty({ type: () => [HiddenHopItemDto] })
	@Expose()
	@TransformType(() => HiddenHopItemDto)
	public items!: Array<HiddenHopItemDto>;
}

@Injectable()
@ApiService({ entity: HiddenHopGameEntity } as never)
class HiddenHopGameService extends ApiServiceBase<HiddenHopGameEntity> {
	@InjectRepository(HiddenHopGameEntity)
	public readonly repository!: Repository<HiddenHopGameEntity>;
}

const createController = (name: string, fields: Record<string, unknown>, responseDto?: Type<unknown>, responseRelations?: Record<string, unknown>): Type<unknown> => {
	class HiddenHopController {
		@Inject(HiddenHopGameService)
		public readonly service!: HiddenHopGameService;
	}

	Object.defineProperty(HiddenHopController, "name", { value: `${name}Controller` });

	return ApiController<HiddenHopGameEntity>({
		entity: HiddenHopGameEntity,
		name,
		path: name,
		routes: {
			[EApiRouteType.CREATE]: DISABLED,
			[EApiRouteType.DELETE]: DISABLED,
			[EApiRouteType.GET]: DISABLED,
			[EApiRouteType.GET_LIST]: {
				...(responseDto ? { dto: { [EApiDtoType.RESPONSE]: responseDto } } : {}),
				...(responseRelations ? { relations: { response: responseRelations } } : {}),
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: { fields, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						order: { fields: {}, tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: "id" }], unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
					},
				},
			},
			[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
			[EApiRouteType.UPDATE]: DISABLED,
		},
	} as never)(HiddenHopController) as Type<unknown>;
};

describe("A one-hop filter over a relation the list response hides (E2E)", () => {
	let app: INestApplication | undefined;
	let document: OpenAPIObject;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [createController("hiddenHopGames", { "provider.id": { allowedOperations: [EFilterOperation.EQ, EFilterOperation.IN], isEnabled: true, maxValues: 5 }, "provider.name": { allowedOperations: [EFilterOperation.EQ, EFilterOperation.STARTS], isEnabled: true } }), createController("hiddenHopPublished", { "publisher.studio.name": REQUIRED }, undefined, { load: { include: { publisher: true } }, reference: { shape: EApiControllerRelationReferenceShape.OBJECT } })],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: ENTITIES, synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature(ENTITIES), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [HiddenHopGameService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
		fastify = app.getHttpAdapter().getInstance();

		const providers: Repository<HiddenHopProviderEntity> = app.get(getRepositoryToken(HiddenHopProviderEntity));
		const games: Repository<HiddenHopGameEntity> = app.get(getRepositoryToken(HiddenHopGameEntity));

		await app.get<Repository<HiddenHopStudioEntity>>(getRepositoryToken(HiddenHopStudioEntity)).save([
			{ id: STUDIO_NORTH, name: "north" },
			{ id: STUDIO_SOUTH, name: "south" },
		]);
		await providers.save([
			{ id: PROVIDER_ALPHA, name: "alpha", studio: { id: STUDIO_NORTH } },
			{ id: PROVIDER_BETA, name: "beta", studio: { id: STUDIO_SOUTH } },
		]);
		await games.save([
			{ id: "b0000000-0000-4000-8000-000000000001", name: "one", provider: { id: PROVIDER_ALPHA }, publisher: { id: PROVIDER_BETA } },
			{ id: "b0000000-0000-4000-8000-000000000002", name: "two", provider: { id: PROVIDER_BETA }, publisher: { id: PROVIDER_ALPHA } },
			{ id: "b0000000-0000-4000-8000-000000000003", name: "three", provider: { id: PROVIDER_ALPHA }, publisher: { id: PROVIDER_ALPHA } },
		]);
	});

	afterAll(async () => {
		await app?.close();
	});

	const names = async (query: string): Promise<Array<string>> => {
		const response = await fastify.inject({ method: "GET", url: `/hiddenHopGames?limit=10&page=1&${query}` });

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);

		const { items } = response.json() as { items: Array<Record<string, unknown>> };

		// The response still hides the provider.
		expect(items.every((item: Record<string, unknown>): boolean => !("provider" in item))).toBe(true);

		return items.map((item: Record<string, unknown>): string => String(item.name)).toSorted();
	};

	it("filters by a column of the hidden relation", async () => {
		expect(await names("provider.name[operator]=eq&provider.name[value]=alpha")).toEqual(["one", "three"]);
		expect(await names("provider.name[operator]=starts&provider.name[value]=be")).toEqual(["two"]);
		expect(await names(`provider.id[operator]=in&provider.id[values]=${PROVIDER_BETA}`)).toEqual(["two"]);
		expect(await names("")).toEqual(["one", "three", "two"]);
	});

	it("answers 400 for an operator or a value count the entry does not allow", async () => {
		for (const query of ["provider.name[operator]=ne&provider.name[value]=alpha", `provider.id[operator]=in${"&provider.id[values]=".concat(PROVIDER_ALPHA).repeat(6)}`]) {
			const response = await fastify.inject({ method: "GET", url: `/hiddenHopGames?limit=10&page=1&${query}` });

			expect(response.statusCode).toBe(HttpStatus.BAD_REQUEST);
		}
	});

	it("publishes the declared keys in OpenAPI", () => {
		const parameters: Array<string> = ((document.paths["/hiddenHopGames"]?.get?.parameters ?? []) as Array<{ name: string }>).map(({ name }: { name: string }): string => name);

		expect(parameters.some((name: string): boolean => name.startsWith("provider.name"))).toBe(true);
		expect(parameters.some((name: string): boolean => name.startsWith("provider.id"))).toBe(true);
	});

	it.each([
		["one hop", "provider.name"],
		["two hops", "provider.studio.name"],
	])("refuses at startup a required EQ filter over %s of the hidden relation", (_case: string, path: string) => {
		expect(() => createController("hiddenHopRequired", { [path]: REQUIRED })).toThrowError(`Controller "hiddenHopRequiredController" route "getList": GET_LIST filter field "${path}" is required (missingBehavior REJECT) and allows "eq" or "in" over relation "provider", which the list response does not publish in any form`);
	});

	it("refuses at startup a required EQ filter over a relation a manual list response leaves out", () => {
		const controller: Type<unknown> = createController("hiddenHopManual", { "publisher.studio.name": REQUIRED }, HiddenHopListDto);

		expect(() => new (controller as new () => unknown)()).toThrowError('GET_LIST filter field "publisher.studio.name" is required (missingBehavior REJECT) and allows "eq" or "in" over relation "publisher"');
	});

	it("keeps a required filter over a relation the list publishes as a reference", async () => {
		const missing = await fastify.inject({ method: "GET", url: "/hiddenHopPublished?limit=10&page=1" });
		const filtered = await fastify.inject({ method: "GET", url: "/hiddenHopPublished?limit=10&page=1&publisher.studio.name[operator]=eq&publisher.studio.name[value]=north" });

		expect(missing.statusCode).toBe(HttpStatus.BAD_REQUEST);
		expect(filtered.statusCode, JSON.stringify(filtered.json())).toBe(HttpStatus.OK);
		expect((filtered.json() as { items: Array<{ name: string; publisher: unknown }> }).items.map(({ name, publisher }: { name: string; publisher: unknown }): [string, unknown] => [name, publisher]).toSorted()).toEqual([
			["three", { id: PROVIDER_ALPHA }],
			["two", { id: PROVIDER_ALPHA }],
		]);
	});

	it("still refuses fixed conditions on a one-hop key over the hidden relation at startup", () => {
		expect(() => createController("hiddenHopConditions", { "provider.id": { allowedOperations: [EFilterOperation.EQ], isEnabled: true, relationConditions: [{ field: "name", operator: EFilterOperation.EQ, value: "alpha" }] } })).toThrowError('GET_LIST filter field "provider.id" is not an enabled direct scalar or one-hop to-one scalar path');
	});
});
