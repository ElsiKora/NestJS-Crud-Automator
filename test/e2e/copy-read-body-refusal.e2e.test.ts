import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { Repository } from "typeorm";

import { Body, Controller, HttpCode, Inject, Injectable, Post, ValidationPipe } from "@nestjs/common";
import { APP_PIPE } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyCopy, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiDtoType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

@Entity("e2e_copy_read_body_tags")
class E2eCopyReadBodyTagEntity {
	@ApiPropertyDescribe({ description: "copyReadBodyTagId", type: EApiPropertyDescribeType.UUID })
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ApiPropertyDescribe({ description: "copyReadBodyTagLabel", exampleValue: "Label", format: EApiPropertyStringType.STRING, maxLength: 20, minLength: 1, pattern: "/^[A-Za-z]+$/", type: EApiPropertyDescribeType.STRING })
	@Column({ type: "varchar" })
	public label!: string;
}

// A manual child that takes its route context from the generated DTO that holds it.
class E2eCopyReadBodyTagReferenceDto {
	@ApiPropertyCopy({ entity: E2eCopyReadBodyTagEntity, propertyName: "label", shouldAutoResolveContext: true })
	public label!: string;
}

@Entity("e2e_copy_read_body_holders")
class E2eCopyReadBodyHolderEntity {
	@ApiPropertyDescribe({ description: "copyReadBodyHolderId", type: EApiPropertyDescribeType.UUID })
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ApiPropertyDescribe({ dataType: E2eCopyReadBodyTagReferenceDto, description: "copyReadBodyHolderTag", shouldValidateNested: true, type: EApiPropertyDescribeType.OBJECT })
	@Column({ type: "simple-json" })
	public tag!: E2eCopyReadBodyTagReferenceDto;
}

@Injectable()
@ApiService({ entity: E2eCopyReadBodyHolderEntity })
class E2eCopyReadBodyHolderService extends ApiServiceBase<E2eCopyReadBodyHolderEntity> {
	@InjectRepository(E2eCopyReadBodyHolderEntity)
	public readonly repository!: Repository<E2eCopyReadBodyHolderEntity>;
}

@ApiController<E2eCopyReadBodyHolderEntity>({
	entity: E2eCopyReadBodyHolderEntity,
	name: "E2eCopyReadBodyHolders",
	path: "copy-read-body-holders",
	routes: {
		[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
		[EApiRouteType.GET_LIST]: { generation: { isEnabled: false } },
		[EApiRouteType.UPDATE]: { generation: { isEnabled: false } },
	},
})
class E2eCopyReadBodyHolderController {
	public constructor(@Inject(E2eCopyReadBodyHolderService) public readonly service: E2eCopyReadBodyHolderService) {}
}

class E2eCopyReadBodyCreateDto {
	@ApiPropertyCopy({ dtoType: EApiDtoType.BODY, entity: E2eCopyReadBodyTagEntity, method: EApiRouteType.CREATE, propertyName: "label" })
	public label!: string;
}

@Controller("copy-read-body-plain")
class E2eCopyReadBodyPlainController {
	@HttpCode(200)
	@Post()
	public echo(@Body() body: E2eCopyReadBodyCreateDto): E2eCopyReadBodyCreateDto {
		return body;
	}
}

describe("ApiPropertyCopy BODY copies and the method that reads them (E2E)", () => {
	let app: INestApplication | undefined;
	let fastify: { inject: (options: { method: string; payload?: unknown; url: string }) => Promise<{ body: string; json: () => Record<string, unknown>; statusCode: number }> };

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [E2eCopyReadBodyHolderController, E2eCopyReadBodyPlainController],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: [E2eCopyReadBodyHolderEntity, E2eCopyReadBodyTagEntity], logging: false, synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([E2eCopyReadBodyHolderEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [{ provide: APP_PIPE, useValue: new ValidationPipe({ forbidNonWhitelisted: true, transform: true, whitelist: true }) }, E2eCopyReadBodyHolderService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();
	});

	afterAll(async () => {
		await app?.close();
	});

	it("refuses a missing required member of a CREATE BODY copy", async () => {
		const missing = await fastify.inject({ method: "POST", payload: {}, url: "/copy-read-body-plain" });
		const given = await fastify.inject({ method: "POST", payload: { label: "Tag" }, url: "/copy-read-body-plain" });

		expect(missing.statusCode, missing.body).toBe(400);
		expect(given.statusCode, given.body).toBe(200);
		expect(given.json()).toEqual({ label: "Tag" });
	});

	it("keeps the auto-resolved copies of generated routes: the CREATE body requires the member and GET answers it", async () => {
		const missing = await fastify.inject({ method: "POST", payload: { tag: {} }, url: "/copy-read-body-holders" });
		const created = await fastify.inject({ method: "POST", payload: { tag: { label: "Tag" } }, url: "/copy-read-body-holders" });

		expect(missing.statusCode, missing.body).toBe(400);
		expect(created.statusCode, created.body).toBe(201);

		const read = await fastify.inject({ method: "GET", url: `/copy-read-body-holders/${String(created.json().id)}` });

		expect(read.statusCode, read.body).toBe(200);
		expect(read.json().tag).toEqual({ label: "Tag" });
	});

	it.each([EApiRouteType.DELETE, EApiRouteType.GET, EApiRouteType.GET_LIST])("refuses at declaration a BODY copy of method %s", (method: EApiRouteType) => {
		expect(() => {
			class E2eCopyReadBodyFilterDto {
				@ApiPropertyCopy({ dtoType: EApiDtoType.BODY, entity: E2eCopyReadBodyTagEntity, method, propertyName: "label" })
				public label!: string;
			}

			return E2eCopyReadBodyFilterDto;
		}).toThrow(`ApiPropertyCopy on "E2eCopyReadBodyFilterDto.label" copies entity property "label" as a BODY member of method ${method}, but no BODY member of GET, GET_LIST or DELETE is required, so a missing value would pass validation.`);
	});
});
