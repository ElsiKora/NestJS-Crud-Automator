import "reflect-metadata";

import type { ArgumentsHost, ExceptionFilter, INestApplication, Provider, Type } from "@nestjs/common";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSource, Repository } from "typeorm";

import { Catch, Controller, HttpStatus, Inject, Param, RequestMethod, Scope } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, Entity, ManyToOne, PrimaryColumn, type Relation } from "typeorm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiRouteCustom, ApiService, ApiServiceBase, ApiSubscriberModule, EApiControllerRelationReferenceShape, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

const PROFILE_ID: string = "91000000-0000-4000-8000-000000000001";
const ACCOUNT_ID: string = "91000000-0000-4000-8000-000000000002";
const POST_ID: string = "91000000-0000-4000-8000-000000000003";
const CREATED_POST_ID: string = "91000000-0000-4000-8000-000000000004";

const NAME_DESCRIBE = { description: "name", exampleValue: "Name", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[A-Za-z]+$/", type: EApiPropertyDescribeType.STRING } as const;

@Entity("e2e_response_nested_key_profiles")
class ResponseNestedKeyProfileEntity {
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	@PrimaryColumn({ type: "varchar" })
	public id!: string;
}

@Entity("e2e_response_nested_key_accounts")
class ResponseNestedKeyAccountEntity {
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ApiPropertyDescribe(NAME_DESCRIBE)
	@Column({ type: "varchar" })
	public name!: string;

	@ApiPropertyDescribe({ description: "profile", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => ResponseNestedKeyProfileEntity, { nullable: true })
	public profile?: Relation<ResponseNestedKeyProfileEntity> | null;
}

@Entity("e2e_response_nested_key_posts")
class ResponseNestedKeyPostEntity {
	@ApiPropertyDescribe({ description: "account", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => ResponseNestedKeyAccountEntity, { nullable: true })
	public account?: Relation<ResponseNestedKeyAccountEntity> | null;

	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ApiPropertyDescribe(NAME_DESCRIBE)
	@Column({ type: "varchar" })
	public name!: string;
}

@ApiService<ResponseNestedKeyPostEntity>({ entity: ResponseNestedKeyPostEntity })
class ResponseNestedKeyPostService extends ApiServiceBase<ResponseNestedKeyPostEntity> {
	public constructor(@InjectRepository(ResponseNestedKeyPostEntity) public readonly repository: Repository<ResponseNestedKeyPostEntity>) {
		super();
	}
}

@Catch()
class ResponseNestedKeyCaptureFilter implements ExceptionFilter {
	public static captured: unknown;

	public catch(exception: unknown, host: ArgumentsHost): void {
		ResponseNestedKeyCaptureFilter.captured = exception;
		void host.switchToHttp().getResponse<{ code: (status: number) => { send: (body: unknown) => void } }>().code(HttpStatus.INTERNAL_SERVER_ERROR).send({ statusCode: HttpStatus.INTERNAL_SERVER_ERROR });
	}
}

const entities = [ResponseNestedKeyProfileEntity, ResponseNestedKeyAccountEntity, ResponseNestedKeyPostEntity];
const DISABLED = { generation: { isEnabled: false } } as const;

/**
 * Builds a controller whose generated GET and CREATE answer with the given response include.
 * @param {string} name - Controller class name.
 * @param {Record<string, unknown>} include - Response include of the routes.
 * @returns {Type<unknown>} Controller class.
 */
function createGeneratedController(name: string, include: Record<string, unknown>): Type<unknown> {
	const relations: object = { response: { load: { include }, reference: { key: "id", shape: EApiControllerRelationReferenceShape.OBJECT } } };
	const controller: Type<{ service: ResponseNestedKeyPostService }> = {
		[name]: class {
			public readonly service!: ResponseNestedKeyPostService;
		},
	}[name] as Type<{ service: ResponseNestedKeyPostService }>;

	Inject(ResponseNestedKeyPostService)(controller.prototype as object, "service");

	return ApiController<ResponseNestedKeyPostEntity>({
		entity: ResponseNestedKeyPostEntity,
		name,
		path: "response-nested-key-posts",
		routes: {
			[EApiRouteType.CREATE]: { relations },
			[EApiRouteType.DELETE]: DISABLED,
			[EApiRouteType.GET]: { relations },
			[EApiRouteType.GET_LIST]: DISABLED,
			[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
			[EApiRouteType.UPDATE]: DISABLED,
		},
	} as never)(controller) as Type<unknown>;
}

/**
 * Builds a controller of one custom route that reloads its response row with the given response include.
 * @param {Record<string, unknown>} include - Response include of the route.
 * @returns {Type<unknown>} Controller class.
 */
function createCustomController(include: Record<string, unknown>): Type<unknown> {
	class ResponseNestedKeyCustomController {
		public readonly service!: ResponseNestedKeyPostService;

		public async read(id: string): Promise<null | ResponseNestedKeyPostEntity> {
			return await this.service.repository.findOne({ where: { id } });
		}
	}

	Inject(ResponseNestedKeyPostService)(ResponseNestedKeyCustomController.prototype, "service");
	Param("id")(ResponseNestedKeyCustomController.prototype, "read", 0);

	const descriptor: PropertyDescriptor = Object.getOwnPropertyDescriptor(ResponseNestedKeyCustomController.prototype, "read") as PropertyDescriptor;

	ApiRouteCustom<ResponseNestedKeyPostEntity>({
		relations: { response: { load: { include }, reference: { key: "id", shape: EApiControllerRelationReferenceShape.OBJECT } } },
		resource: { action: "custom.read", entity: ResponseNestedKeyPostEntity },
		response: { status: HttpStatus.OK, type: undefined },
		route: { method: RequestMethod.GET, path: "response-nested-key-custom/:id" },
	} as never)(ResponseNestedKeyCustomController.prototype, "read", descriptor);
	Object.defineProperty(ResponseNestedKeyCustomController.prototype, "read", descriptor);

	Controller()(ResponseNestedKeyCustomController);

	return ResponseNestedKeyCustomController;
}

// CREATE registers its checks before GET, so it is the route the message names.
const OWNER_GENERATED: string = "Controller ResponseNestedKeyColumnController route create";
const OWNER_CUSTOM: string = "Custom route ResponseNestedKeyCustomController.read";

describe.each([
	{ databaseName: "SQLite", isPostgres: false },
	{ databaseName: "PostgreSQL", isPostgres: true },
])("response include nested keys on $databaseName (E2E)", ({ isPostgres }: { databaseName: string; isPostgres: boolean }) => {
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer | undefined;

	const typeOrmOptions = (): TypeOrmModuleOptions => (container ? { dropSchema: true, entities, synchronize: true, type: "postgres", url: container.getConnectionUri() } : { database: ":memory:", dropSchema: true, entities, synchronize: true, type: "better-sqlite3" });

	/**
	 * Starts an application over one controller with seeded rows.
	 * @param {Type<unknown>} controller - Controller class.
	 * @param {Array<Provider>} [providers] - Providers of the module, the post service by default.
	 * @returns {Promise<INestApplication>} The initialized application.
	 */
	const start = async (controller: Type<unknown>, providers: Array<Provider> = [ResponseNestedKeyPostService]): Promise<INestApplication> => {
		const moduleReference = await Test.createTestingModule({
			controllers: [controller],
			imports: [TypeOrmModule.forRoot(typeOrmOptions()), TypeOrmModule.forFeature(entities), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers,
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });

		try {
			await app.init();
		} catch (error) {
			await app.close();
			app = undefined;

			throw error;
		}

		const dataSource: DataSource = app.get<DataSource>(getDataSourceToken());

		await dataSource.getRepository(ResponseNestedKeyProfileEntity).save({ id: PROFILE_ID });
		await dataSource.getRepository(ResponseNestedKeyAccountEntity).save({ id: ACCOUNT_ID, name: "Account", profile: { id: PROFILE_ID } });
		await dataSource.getRepository(ResponseNestedKeyPostEntity).save({ account: { id: ACCOUNT_ID }, id: POST_ID, name: "Post" });

		return app;
	};

	const inject = (application: INestApplication) => application.getHttpAdapter().getInstance() as { inject: (options: { method: string; payload?: Record<string, unknown>; url: string }) => Promise<{ body: string; json: () => unknown; statusCode: number }> };

	beforeAll(async () => {
		if (isPostgres) {
			container = await new PostgreSqlContainer("postgres:17-alpine").start();
		}
	}, 120_000);

	afterEach(async () => {
		await app?.close();
		app = undefined;
	});

	afterAll(async () => {
		await container?.stop();
	});

	it("fails application bootstrap for a generated route whose nested include key is a column", async () => {
		await expect(start(createGeneratedController("ResponseNestedKeyColumnController", { account: { id: true } }))).rejects.toThrow(`${OWNER_GENERATED} relations.response key "account.id" is not a relation on ${ResponseNestedKeyAccountEntity.name}. A nested include key names a relation or embedded property of ${ResponseNestedKeyAccountEntity.name}, as TypeORM reads find relations: remove "id", and set "account" to true or {} to load it without nested relations.`);
	});

	it("fails application bootstrap for a key below a nested relation", async () => {
		await expect(start(createGeneratedController("ResponseNestedKeyColumnController", { account: { profile: { id: true } } }))).rejects.toThrow(`${OWNER_GENERATED} relations.response key "account.profile.id" is not a relation on ${ResponseNestedKeyProfileEntity.name}`);
	});

	it("fails application bootstrap for a custom route whose nested include key is a column", async () => {
		await expect(start(createCustomController({ account: { name: true } }))).rejects.toThrow(`${OWNER_CUSTOM} relations.response key "account.name" is not a relation on ${ResponseNestedKeyAccountEntity.name}`);
	});

	it.each([
		{ include: { account: {} }, label: "{ account: {} }" },
		{ include: { account: { profile: true } }, label: "a nested relation" },
	])("starts with $label and publishes the reference", async ({ include }: { include: Record<string, unknown> }) => {
		const application: INestApplication = await start(createGeneratedController("ResponseNestedKeyValidController", include));
		const read = await inject(application).inject({ method: "GET", url: `/response-nested-key-posts/${POST_ID}` });

		expect(read.statusCode, read.body).toBe(HttpStatus.OK);
		expect(read.json()).toEqual({ account: { id: ACCOUNT_ID }, id: POST_ID, name: "Post" });
	});

	it("starts a custom route with a nested relation and publishes the reference", async () => {
		const application: INestApplication = await start(createCustomController({ account: { profile: true } }));
		const read = await inject(application).inject({ method: "GET", url: `/response-nested-key-custom/${POST_ID}` });

		expect(read.statusCode, read.body).toBe(HttpStatus.OK);
		expect(read.json()).toEqual({ account: { id: ACCOUNT_ID }, id: POST_ID, name: "Post" });
	});

	it("refuses the first request of a REQUEST-scoped controller before it writes, which no bootstrap hook reaches", async () => {
		ResponseNestedKeyCaptureFilter.captured = undefined;
		const application: INestApplication = await start(createGeneratedController("ResponseNestedKeyScopedController", { account: { id: true } }), [
			{ provide: ResponseNestedKeyPostService, scope: Scope.REQUEST, useClass: ResponseNestedKeyPostService },
			{ provide: APP_FILTER, useClass: ResponseNestedKeyCaptureFilter },
		]);
		const created = await inject(application).inject({ method: "POST", payload: { id: CREATED_POST_ID, name: "Created" }, url: "/response-nested-key-posts" });

		expect(created.statusCode, created.body).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
		expect((ResponseNestedKeyCaptureFilter.captured as Error).message).toContain(`Controller ResponseNestedKeyScopedController route create relations.response key "account.id" is not a relation on ${ResponseNestedKeyAccountEntity.name}`);
		expect(
			await application
				.get<DataSource>(getDataSourceToken())
				.getRepository(ResponseNestedKeyPostEntity)
				.findOne({ where: { id: CREATED_POST_ID } }),
		).toBeNull();
	});

	it("refuses the first request of a REQUEST-scoped custom route before its handler runs", async () => {
		ResponseNestedKeyCaptureFilter.captured = undefined;
		const application: INestApplication = await start(createCustomController({ account: { id: true } }), [
			{ provide: ResponseNestedKeyPostService, scope: Scope.REQUEST, useClass: ResponseNestedKeyPostService },
			{ provide: APP_FILTER, useClass: ResponseNestedKeyCaptureFilter },
		]);
		const read = await inject(application).inject({ method: "GET", url: `/response-nested-key-custom/${POST_ID}` });

		expect(read.statusCode, read.body).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
		expect((ResponseNestedKeyCaptureFilter.captured as Error).message).toContain(`${OWNER_CUSTOM} relations.response key "account.id" is not a relation on ${ResponseNestedKeyAccountEntity.name}`);
	});
});
