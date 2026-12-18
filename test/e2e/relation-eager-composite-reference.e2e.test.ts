import "reflect-metadata";

import type { INestApplication, Type } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { TSwaggerSchemaObject } from "@type/swagger";
import type { Repository } from "typeorm";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { getRepositoryToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

const DISABLED = { generation: { isEnabled: false } } as const;
const ENTRY_ID: string = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const describeText = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "eu", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[a-z0-9]+$/", type: EApiPropertyDescribeType.STRING });

@Entity("eager_composite_targets")
class EagerCompositeTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@describeText("region")
	public region!: string;

	@PrimaryColumn({ type: "varchar" })
	@describeText("code")
	public code!: string;

	@Column({ type: "varchar" })
	@describeText("name")
	public name!: string;
}

@Entity("eager_composite_entries")
class EagerCompositeEntryEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@Column({ type: "varchar" })
	@describeText("label")
	public label!: string;

	@ManyToOne(() => EagerCompositeTargetEntity, { eager: true, nullable: false })
	@JoinColumn([
		{ name: "targetRegion", referencedColumnName: "region" },
		{ name: "targetCode", referencedColumnName: "code" },
	])
	@ApiPropertyDescribe({ description: "target", type: EApiPropertyDescribeType.RELATION })
	public target!: EagerCompositeTargetEntity;
}

@Entity("eager_composite_undescribed_targets")
class EagerCompositeUndescribedTargetEntity {
	@PrimaryColumn({ type: "varchar" })
	@describeText("region")
	public region!: string;

	@PrimaryColumn({ type: "varchar" })
	public code!: string;
}

@Entity("eager_composite_undescribed_entries")
class EagerCompositeUndescribedEntryEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ManyToOne(() => EagerCompositeUndescribedTargetEntity, { eager: true, nullable: false })
	@JoinColumn([
		{ name: "targetRegion", referencedColumnName: "region" },
		{ name: "targetCode", referencedColumnName: "code" },
	])
	@ApiPropertyDescribe({ description: "target", type: EApiPropertyDescribeType.RELATION })
	public target!: EagerCompositeUndescribedTargetEntity;
}

@Injectable()
@ApiService({ entity: EagerCompositeEntryEntity } as never)
class EagerCompositeEntryService extends ApiServiceBase<EagerCompositeEntryEntity> {
	@InjectRepository(EagerCompositeEntryEntity)
	public readonly repository!: Repository<EagerCompositeEntryEntity>;
}

const createController = <E extends object>(entity: new () => E, path: string): Type<unknown> => {
	class EagerCompositeController {
		@Inject(EagerCompositeEntryService)
		public readonly service!: EagerCompositeEntryService;
	}

	Object.defineProperty(EagerCompositeController, "name", { value: `${path}Controller` });

	return ApiController<E>({
		entity,
		name: path,
		path,
		routes: {
			[EApiRouteType.CREATE]: DISABLED,
			[EApiRouteType.DELETE]: DISABLED,
			[EApiRouteType.GET]: {},
			[EApiRouteType.GET_LIST]: {},
			[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
			[EApiRouteType.UPDATE]: DISABLED,
		},
	} as never)(EagerCompositeController) as Type<unknown>;
};

describe("Eager relation to a target with a composite primary key (E2E)", () => {
	let app: INestApplication | undefined;
	let document: OpenAPIObject;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [createController(EagerCompositeEntryEntity, "eagerCompositeEntries")],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: [EagerCompositeTargetEntity, EagerCompositeEntryEntity], synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([EagerCompositeTargetEntity, EagerCompositeEntryEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [EagerCompositeEntryService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
		fastify = app.getHttpAdapter().getInstance();

		await app.get<Repository<EagerCompositeTargetEntity>>(getRepositoryToken(EagerCompositeTargetEntity)).save({ code: "one", name: "first", region: "eu" });
		await app.get<Repository<EagerCompositeEntryEntity>>(getRepositoryToken(EagerCompositeEntryEntity)).save({ id: ENTRY_ID, label: "entry", target: { code: "one", region: "eu" } });
	});

	afterAll(async () => {
		await app?.close();
	});

	const resolve = (schema: unknown): TSwaggerSchemaObject => {
		let current: Record<string, unknown> = schema as Record<string, unknown>;

		while (current.$ref !== undefined || current.allOf !== undefined) {
			if (typeof current.$ref === "string") {
				current = document.components?.schemas?.[current.$ref.replace("#/components/schemas/", "")] as Record<string, unknown>;
			} else {
				current = (current.allOf as Array<Record<string, unknown>>)[0] as Record<string, unknown>;
			}
		}

		return current as TSwaggerSchemaObject;
	};

	const getTargetSchema = (path: string, isList: boolean): TSwaggerSchemaObject => {
		const responses: Record<string, { content?: Record<string, { schema: unknown }> }> = (document.paths[path]?.get?.responses ?? {}) as Record<string, { content?: Record<string, { schema: unknown }> }>;
		let item: TSwaggerSchemaObject = resolve(responses["200"]?.content?.["application/json"]?.schema);

		if (isList) {
			item = resolve((item.properties?.items as TSwaggerSchemaObject).items);
		}

		return resolve(item.properties?.target);
	};

	it.each([
		{ isList: false, path: "/eagerCompositeEntries/{id}" },
		{ isList: true, path: "/eagerCompositeEntries" },
	])("publishes $path's eager target as its primary key columns, all required", ({ isList, path }: { isList: boolean; path: string }) => {
		const target: TSwaggerSchemaObject = getTargetSchema(path, isList);

		expect(Object.keys(target.properties ?? {}).toSorted()).toEqual(["code", "region"]);
		expect([...(target.required ?? [])].toSorted()).toEqual(["code", "region"]);
		expect((target.properties?.region as TSwaggerSchemaObject).type).toBe("string");
	});

	it("sends the eager target as its primary key columns on GET and GET_LIST", async () => {
		const get = await fastify.inject({ method: "GET", url: `/eagerCompositeEntries/${ENTRY_ID}` });
		const list = await fastify.inject({ method: "GET", url: "/eagerCompositeEntries?limit=10&page=1" });

		expect(get.statusCode, JSON.stringify(get.json())).toBe(HttpStatus.OK);
		expect((get.json() as { target: unknown }).target).toEqual({ code: "one", region: "eu" });
		expect(list.statusCode, JSON.stringify(list.json())).toBe(HttpStatus.OK);
		expect((list.json() as { items: Array<{ target: unknown }> }).items.map(({ target }: { target: unknown }): unknown => target)).toEqual([{ code: "one", region: "eu" }]);
	});

	it("stops at startup when a primary key column of the eager target is not described", () => {
		expect(() => createController(EagerCompositeUndescribedEntryEntity, "eagerCompositeUndescribed")).toThrow('Response relation reference key "code" of EagerCompositeUndescribedEntryEntity.target in');
		expect(() => createController(EagerCompositeUndescribedEntryEntity, "eagerCompositeUndescribed")).toThrow("must be described with @ApiPropertyDescribe on EagerCompositeUndescribedTargetEntity");
	});
});
