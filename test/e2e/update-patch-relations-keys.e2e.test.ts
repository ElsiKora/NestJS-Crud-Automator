import "reflect-metadata";

import type { ExecutionContext, INestApplication, Type } from "@nestjs/common";
import type { IAuthGuard } from "@nestjs/passport";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FindOptionsWhere, Relation, Repository } from "typeorm";
import type { IApiAuthorizationPolicySubscriberContext, IApiSubscriberFunctionExecutionContext, IApiSubscriberFunctionExecutionContextData, TApiFunctionGetProperties } from "../../src/index";

import { Inject, Injectable, Module } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getRepositoryToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
	ApiAuthorizationModule,
	ApiAuthorizationPolicy,
	ApiAuthorizationPolicyBase,
	ApiController,
	ApiControllerSecurable,
	ApiFunctionSubscriber,
	ApiFunctionSubscriberBase,
	ApiPropertyDescribe,
	ApiService,
	ApiServiceBase,
	ApiServiceObservable,
	ApiSubscriberModule,
	AuthorizationResolveDefaultPrincipal,
	EApiAuthenticationType,
	EApiAuthorizationMode,
	EApiFunctionTransactionMode,
	EApiFunctionType,
	EApiFunctionUpdatePersistenceMode,
	EApiPropertyDescribeType,
	EApiPropertyNumberType,
	EApiPropertyStringType,
	EApiRouteType,
} from "../../src/index";

const ARTICLE_ID: number = 7;
const OPERATOR_ID: string = "operator-1";
const POLICY_NAMESPACE: string = "patch-minors";
// The request names the scope the policy adds, so one route answers both inside and outside a scope.
const SCOPE_HEADER: string = "x-patch-minors-scope";
const TENANT_IN: string = "tenant-in";
const TENANT_OUT: string = "tenant-out";
// The machine running the containers may be loaded, so a request gets more time than the default.
const TEST_TIMEOUT: number = 60_000;

type TDatabase = "postgres" | "sqlite";

const DATABASES: Array<{ database: TDatabase; databaseName: string }> = [
	{ database: "sqlite", databaseName: "SQLite" },
	{ database: "postgres", databaseName: "PostgreSQL" },
];

const describeText: PropertyDecorator = ApiPropertyDescribe({ description: "text", exampleValue: "value", format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING });
const describeInteger: PropertyDecorator = ApiPropertyDescribe({ description: "integer", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 1000, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER });

@Entity("patch_minors_operators")
class PatchMinorsOperatorEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@describeText
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeText
	public name!: string;
}

@Entity("patch_minors_articles")
class PatchMinorsArticleEntity {
	@PrimaryColumn({ type: "integer" })
	@describeInteger
	public id!: number;

	@Column({ length: 64, type: "varchar" })
	@describeText
	public name!: string;

	@Column({ length: 64, type: "varchar" })
	@describeText
	public tenant!: string;

	@OneToMany(() => PatchMinorsCommentEntity, (comment: PatchMinorsCommentEntity) => comment.article, { eager: true })
	public comments?: Array<PatchMinorsCommentEntity>;

	@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => PatchMinorsOperatorEntity, { eager: true, nullable: true })
	public owner?: null | Relation<PatchMinorsOperatorEntity>;

	@Column({ length: 64, name: "ownerId", nullable: true, type: "varchar" })
	public ownerId?: null | string;
}

@Entity("patch_minors_comments")
class PatchMinorsCommentEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	public text!: string;

	@JoinColumn({ name: "articleId" })
	@ManyToOne(() => PatchMinorsArticleEntity, (article: PatchMinorsArticleEntity) => article.comments)
	public article?: Relation<PatchMinorsArticleEntity>;

	@Column({ name: "articleId", type: "integer" })
	public articleId!: number;
}

/**
 * Builds the service of an entity in one persistence mode.
 * @template E Entity type.
 * @param {new () => E} entity - Entity of the service.
 * @param {EApiFunctionUpdatePersistenceMode} persistenceMode - Persistence of its update.
 * @returns {Type<ApiServiceBase<E>>} The service class.
 */
function createService<E extends object>(entity: new () => E, persistenceMode: EApiFunctionUpdatePersistenceMode): Type<ApiServiceBase<E>> {
	@Injectable()
	@ApiServiceObservable()
	@ApiService<E>({ entity, functions: { [EApiFunctionType.UPDATE]: { persistenceMode, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } } } as never)
	class PatchMinorsService extends ApiServiceBase<E> {
		@InjectRepository(entity)
		public readonly repository!: Repository<E>;
	}

	Object.defineProperty(PatchMinorsService, "name", { value: `${entity.name}${persistenceMode}Service` });

	return PatchMinorsService;
}

const ArticlePatchService: Type<ApiServiceBase<PatchMinorsArticleEntity>> = createService(PatchMinorsArticleEntity, EApiFunctionUpdatePersistenceMode.PATCH);
const ArticleSaveService: Type<ApiServiceBase<PatchMinorsArticleEntity>> = createService(PatchMinorsArticleEntity, EApiFunctionUpdatePersistenceMode.SAVE);

// The scopes a request can name, by entity.
const ARTICLE_SCOPES: Record<string, FindOptionsWhere<PatchMinorsArticleEntity>> = {
	in: { tenant: TENANT_IN },
	out: { tenant: TENANT_OUT },
};

// What the article's GET subscriber does to the read: order it through the eager owner.
const GET_CHANGES: Record<string, TApiFunctionGetProperties<PatchMinorsArticleEntity>> = {
	"owner-order": { order: { owner: { name: "ASC" } } },
};
const getChange: { name?: string } = {};

@Injectable()
@ApiFunctionSubscriber({ entity: PatchMinorsArticleEntity })
class PatchMinorsArticleSubscriber extends ApiFunctionSubscriberBase<PatchMinorsArticleEntity> {
	public async onBeforeGet(context: IApiSubscriberFunctionExecutionContext<PatchMinorsArticleEntity, TApiFunctionGetProperties<PatchMinorsArticleEntity>, IApiSubscriberFunctionExecutionContextData<PatchMinorsArticleEntity>>): Promise<TApiFunctionGetProperties<PatchMinorsArticleEntity> | undefined> {
		const change: TApiFunctionGetProperties<PatchMinorsArticleEntity> | undefined = getChange.name ? GET_CHANGES[getChange.name] : undefined;

		return Promise.resolve(change ? { ...context.result, ...change } : undefined);
	}
}

@Injectable()
class PatchMinorsAuthGuard implements IAuthGuard {
	public canActivate(context: ExecutionContext): boolean {
		context.switchToHttp().getRequest<{ user?: unknown }>().user = { id: "user-1" };

		return true;
	}

	public getAuthenticateOptions(): undefined {
		return undefined;
	}

	public getRequest<TRequest = any>(context: ExecutionContext): TRequest {
		return context.switchToHttp().getRequest();
	}

	public handleRequest<TUser = any>(_error: any, user: any): TUser {
		return user;
	}

	public async logIn(): Promise<void> {
		return Promise.resolve();
	}
}

/**
 * Allows an update inside the scope the request names, or without a scope when it names none.
 * @param {Record<string, object>} scopes - Scopes of the entity.
 * @param {string | undefined} name - Scope the request names.
 * @returns {{ scope?: () => { where: object } }} The allow options.
 */
function readAllowOptions(scopes: Record<string, object>, name: string | undefined): { scope?: () => { where: object } } {
	const where: object | undefined = name === undefined ? undefined : scopes[name];

	return where ? { scope: () => ({ where }) } : {};
}

@Injectable()
@ApiAuthorizationPolicy({ entity: PatchMinorsArticleEntity })
class PatchMinorsArticlePolicy extends ApiAuthorizationPolicyBase<PatchMinorsArticleEntity> {
	public onBeforePartialUpdate(context: IApiAuthorizationPolicySubscriberContext<PatchMinorsArticleEntity>) {
		return this.allow(readAllowOptions(ARTICLE_SCOPES, context.headers?.[SCOPE_HEADER]) as never);
	}

	public onBeforeUpdate(context: IApiAuthorizationPolicySubscriberContext<PatchMinorsArticleEntity>) {
		return this.allow(readAllowOptions(ARTICLE_SCOPES, context.headers?.[SCOPE_HEADER]) as never);
	}
}

/**
 * Builds a securable controller whose generated PATCH and PUT routes run in HOOKS mode over one service.
 * @template E Entity type.
 * @param {new () => E} entity - Entity of the routes.
 * @param {string} path - Route path.
 * @param {Type<ApiServiceBase<E>>} service - Service of the routes.
 * @returns {Type<unknown>} The controller.
 */
function createController<E extends object>(entity: new () => E, path: string, service: Type<ApiServiceBase<E>>): Type<unknown> {
	const routeConfig = { security: { authentication: { guard: PatchMinorsAuthGuard, type: EApiAuthenticationType.USER } }, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } };

	class PatchMinorsController {
		@Inject(service)
		public readonly service!: ApiServiceBase<E>;
	}

	// Every controller of one application needs its own class name, because the name starts its generated DTO names.
	Object.defineProperty(PatchMinorsController, "name", { value: `${path.replaceAll(/-(\w)/gu, (_match: string, letter: string) => letter.toUpperCase())}Controller` });

	const controller = ApiController<E>({
		authorization: { defaultMode: EApiAuthorizationMode.HOOKS, policyNamespace: POLICY_NAMESPACE },
		entity,
		name: path,
		path,
		routes: {
			[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
			[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
			[EApiRouteType.GET]: { generation: { isEnabled: false } },
			[EApiRouteType.GET_LIST]: { generation: { isEnabled: false } },
			[EApiRouteType.PARTIAL_UPDATE]: routeConfig,
			[EApiRouteType.UPDATE]: routeConfig,
		},
	} as never)(PatchMinorsController);
	ApiControllerSecurable()(controller);

	return controller as Type<unknown>;
}

const ARTICLE_ROUTES: Array<{ path: string; persistence: EApiFunctionUpdatePersistenceMode }> = [
	{ path: "patch-minors-articles-patch", persistence: EApiFunctionUpdatePersistenceMode.PATCH },
	{ path: "patch-minors-articles-save", persistence: EApiFunctionUpdatePersistenceMode.SAVE },
];

/**
 * Starts the database a describe block runs on.
 * @param {TDatabase} database - Database kind.
 * @returns {Promise<{ options: TypeOrmModuleOptions; stop: () => Promise<void> }>} Connection options and a stop function.
 */
async function startDatabase(database: TDatabase): Promise<{ options: TypeOrmModuleOptions; stop: () => Promise<void> }> {
	if (database === "postgres") {
		const container: StartedPostgreSqlContainer = await new PostgreSqlContainer("postgres:17-alpine").start();

		return { options: { type: "postgres", url: container.getConnectionUri() }, stop: async () => void (await container.stop()) };
	}

	return { options: { database: ":memory:", type: "better-sqlite3" }, stop: async () => {} };
}

describe.each(DATABASES)("PATCH persistence with eager relations and typed keys on $databaseName (E2E)", ({ database }: { database: TDatabase; databaseName: string }) => {
	let app: INestApplication;
	let fastify: { inject: (options: { headers?: Record<string, string>; method: string; payload?: unknown; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
	let articles: Repository<PatchMinorsArticleEntity>;
	let comments: Repository<PatchMinorsCommentEntity>;
	let stop: () => Promise<void> = async () => {};

	beforeAll(async () => {
		const started: { options: TypeOrmModuleOptions; stop: () => Promise<void> } = await startDatabase(database);
		stop = started.stop;
		const entities: Array<new () => object> = [PatchMinorsOperatorEntity, PatchMinorsArticleEntity, PatchMinorsCommentEntity];

		@Module({
			controllers: [createController(PatchMinorsArticleEntity, ARTICLE_ROUTES[0]!.path, ArticlePatchService), createController(PatchMinorsArticleEntity, ARTICLE_ROUTES[1]!.path, ArticleSaveService)],
			imports: [TypeOrmModule.forRoot({ ...started.options, dropSchema: true, entities, logging: false, synchronize: true } as TypeOrmModuleOptions), TypeOrmModule.forFeature(entities), ApiAuthorizationModule.forRoot({ principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user) } }), ApiSubscriberModule],
			providers: [PatchMinorsAuthGuard, PatchMinorsArticlePolicy, PatchMinorsArticleSubscriber, ArticlePatchService, ArticleSaveService],
		})
		class PatchMinorsAppModule {}

		const moduleReference = await Test.createTestingModule({ imports: [PatchMinorsAppModule] }).compile();
		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		await app.getHttpAdapter().getInstance().ready();
		fastify = app.getHttpAdapter().getInstance();
		articles = app.get(getRepositoryToken(PatchMinorsArticleEntity));
		comments = app.get(getRepositoryToken(PatchMinorsCommentEntity));
		await app.get<Repository<PatchMinorsOperatorEntity>>(getRepositoryToken(PatchMinorsOperatorEntity)).save({ id: OPERATOR_ID, name: "Operator" });
	}, 180_000);

	beforeEach(async () => {
		getChange.name = undefined;
		await comments.createQueryBuilder().delete().execute();
		await articles.createQueryBuilder().delete().execute();
		await articles.save({ id: ARTICLE_ID, name: "Original", ownerId: OPERATOR_ID, tenant: TENANT_IN });
		await comments.save([
			{ articleId: ARTICLE_ID, id: "comment-1", text: "First" },
			{ articleId: ARTICLE_ID, id: "comment-2", text: "Second" },
		]);
	}, TEST_TIMEOUT);

	afterAll(async () => {
		await app?.close();
		await stop();
	}, 120_000);

	async function readArticleName(): Promise<string | undefined> {
		return (await articles.findOne({ loadEagerRelations: false, where: { id: ARTICLE_ID } }))?.name;
	}

	describe.each(ARTICLE_ROUTES)("an entity with an eager many-to-one and an eager one-to-many relation in $persistence persistence", ({ path }: { path: string; persistence: EApiFunctionUpdatePersistenceMode }) => {
		it.each([["PATCH"], ["PUT"]])(
			"updates a row inside the scope through %s",
			async (method: string) => {
				const response = await fastify.inject({ headers: { [SCOPE_HEADER]: "in" }, method, payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(200);
				expect(response.json()).toEqual(expect.objectContaining({ id: ARTICLE_ID, name: "Changed" }));
				expect(await readArticleName()).toBe("Changed");
			},
			TEST_TIMEOUT,
		);

		it.each([["PATCH"], ["PUT"]])(
			"updates a row without a scope through %s",
			async (method: string) => {
				const response = await fastify.inject({ method, payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(200);
				expect(await readArticleName()).toBe("Changed");
			},
			TEST_TIMEOUT,
		);

		it.each([["PATCH"], ["PUT"]])(
			"answers not found for a row outside the scope through %s, leaving it unchanged",
			async (method: string) => {
				const response = await fastify.inject({ headers: { [SCOPE_HEADER]: "out" }, method, payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(404);
				expect(response.json()).toEqual(expect.objectContaining({ message: "PATCHMINORSARTICLEENTITY_NOT_FOUND", statusCode: 404 }));
				expect(await readArticleName()).toBe("Original");
			},
			TEST_TIMEOUT,
		);
	});

	describe.each(ARTICLE_ROUTES)("a GET subscriber that changes the read in $persistence persistence", ({ path }: { path: string; persistence: EApiFunctionUpdatePersistenceMode }) => {
		it(
			"updates a row whose read it orders through the eager owner",
			async () => {
				getChange.name = "owner-order";
				const response = await fastify.inject({ method: "PATCH", payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(200);
				expect(response.json()).toEqual(expect.objectContaining({ id: ARTICLE_ID, name: "Changed" }));
				expect(await readArticleName()).toBe("Changed");
			},
			TEST_TIMEOUT,
		);
	});

	it(
		"answers a direct PATCH update with the eager relations its reread loads, as SAVE does",
		async () => {
			const patched: PatchMinorsArticleEntity = await app.get(ArticlePatchService).update({ id: ARTICLE_ID }, { name: "Patched" });
			const saved: PatchMinorsArticleEntity = await app.get(ArticleSaveService).update({ id: ARTICLE_ID }, { name: "Saved" });

			for (const [result, name] of [
				[patched, "Patched"],
				[saved, "Saved"],
			] as const) {
				expect(result.name).toBe(name);
				expect(result.owner).toEqual(expect.objectContaining({ id: OPERATOR_ID, name: "Operator" }));
				expect(result.comments?.map((comment: PatchMinorsCommentEntity) => comment.id).sort()).toEqual(["comment-1", "comment-2"]);
			}
		},
		TEST_TIMEOUT,
	);
});
