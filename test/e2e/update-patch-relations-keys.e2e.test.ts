import "reflect-metadata";

import type { ExecutionContext, INestApplication, Type } from "@nestjs/common";
import type { IAuthGuard } from "@nestjs/passport";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FindOptionsWhere, Relation, Repository } from "typeorm";
import type { IApiAuthorizationPolicySubscriberContext, IApiSubscriberFunctionErrorExecutionContext, IApiSubscriberFunctionExecutionContext, IApiSubscriberFunctionExecutionContextData, TApiFunctionGetProperties } from "../../src/index";

import { Inject, Injectable, Module } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getRepositoryToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, Entity, Equal, In, JoinColumn, ManyToOne, OneToMany, PrimaryColumn } from "typeorm";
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
const DOCUMENT_ID: string = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const LINE_CODE: string = "line-a";
const LINE_POSITION: number = 2;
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

@Entity("patch_minors_documents")
class PatchMinorsDocumentEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeText
	public name!: string;
}

@Entity("patch_minors_lines")
class PatchMinorsLineEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@describeText
	public code!: string;

	@PrimaryColumn({ type: "integer" })
	@describeInteger
	public position!: number;

	@Column({ length: 64, type: "varchar" })
	@describeText
	public name!: string;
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
const DocumentPatchService: Type<ApiServiceBase<PatchMinorsDocumentEntity>> = createService(PatchMinorsDocumentEntity, EApiFunctionUpdatePersistenceMode.PATCH);
const DocumentSaveService: Type<ApiServiceBase<PatchMinorsDocumentEntity>> = createService(PatchMinorsDocumentEntity, EApiFunctionUpdatePersistenceMode.SAVE);
const LinePatchService: Type<ApiServiceBase<PatchMinorsLineEntity>> = createService(PatchMinorsLineEntity, EApiFunctionUpdatePersistenceMode.PATCH);
const LineSaveService: Type<ApiServiceBase<PatchMinorsLineEntity>> = createService(PatchMinorsLineEntity, EApiFunctionUpdatePersistenceMode.SAVE);

// The scopes a request can name, by entity. A "key" scope names the key of the row in another spelling of its type, which the scope merge pairs with the path value.
const ARTICLE_SCOPES: Record<string, FindOptionsWhere<PatchMinorsArticleEntity>> = {
	in: { tenant: TENANT_IN },
	key: { id: Equal(String(ARTICLE_ID)) as never },
	"key-padded": { id: Equal(`00${ARTICLE_ID}`) as never },
	out: { tenant: TENANT_OUT },
};
const DOCUMENT_SCOPES: Record<string, FindOptionsWhere<PatchMinorsDocumentEntity>> = {
	key: { id: Equal(DOCUMENT_ID.toUpperCase()) },
	"key-mixed": { id: Equal(`${DOCUMENT_ID.slice(0, 9).toUpperCase()}${DOCUMENT_ID.slice(9)}`) },
};
const LINE_SCOPES: Record<string, FindOptionsWhere<PatchMinorsLineEntity>> = {
	key: { code: Equal(LINE_CODE), position: Equal(String(LINE_POSITION)) as never },
	"key-other": { code: Equal(LINE_CODE), position: Equal(String(LINE_POSITION + 1)) as never },
};

// What the article's AFTER_ERROR subscriber read of the patch it received.
const afterErrorPatches: Array<{ keys?: Array<string>; properties: unknown }> = [];
// The error each article AFTER_ERROR subscriber received, by function.
const afterErrors: Array<{ function: string; message: string; status?: number }> = [];
// What the article's GET subscriber does to the read: narrow it to no key, to another key, or order it through the eager owner.
const GET_CHANGES: Record<string, TApiFunctionGetProperties<PatchMinorsArticleEntity>> = {
	"empty-keys": { where: { id: In([]) } },
	"other-key": { where: { id: ARTICLE_ID + 1 } },
	"owner-order": { order: { owner: { name: "ASC" } } },
};
const getChange: { name?: string } = {};

@Injectable()
@ApiFunctionSubscriber({ entity: PatchMinorsArticleEntity })
class PatchMinorsArticleSubscriber extends ApiFunctionSubscriberBase<PatchMinorsArticleEntity> {
	// Reads the patch it receives, as a subscriber that logs or audits it does.
	public async onAfterErrorGet(_context: unknown, error: Error): Promise<void> {
		afterErrors.push({ function: "get", message: error.message, status: (error as { status?: number }).status });

		return Promise.resolve();
	}

	public async onAfterErrorUpdate(context: IApiSubscriberFunctionErrorExecutionContext<PatchMinorsArticleEntity, IApiSubscriberFunctionExecutionContextData<PatchMinorsArticleEntity>>, error: Error): Promise<void> {
		const properties: unknown = context.DATA.properties;
		afterErrorPatches.push({ keys: properties ? Object.keys(properties) : undefined, properties });
		afterErrors.push({ function: "update", message: error.message, status: (error as { status?: number }).status });

		return Promise.resolve();
	}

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

@Injectable()
@ApiAuthorizationPolicy({ entity: PatchMinorsDocumentEntity })
class PatchMinorsDocumentPolicy extends ApiAuthorizationPolicyBase<PatchMinorsDocumentEntity> {
	public onBeforePartialUpdate(context: IApiAuthorizationPolicySubscriberContext<PatchMinorsDocumentEntity>) {
		return this.allow(readAllowOptions(DOCUMENT_SCOPES, context.headers?.[SCOPE_HEADER]) as never);
	}

	public onBeforeUpdate(context: IApiAuthorizationPolicySubscriberContext<PatchMinorsDocumentEntity>) {
		return this.allow(readAllowOptions(DOCUMENT_SCOPES, context.headers?.[SCOPE_HEADER]) as never);
	}
}

@Injectable()
@ApiAuthorizationPolicy({ entity: PatchMinorsLineEntity })
class PatchMinorsLinePolicy extends ApiAuthorizationPolicyBase<PatchMinorsLineEntity> {
	public onBeforePartialUpdate(context: IApiAuthorizationPolicySubscriberContext<PatchMinorsLineEntity>) {
		return this.allow(readAllowOptions(LINE_SCOPES, context.headers?.[SCOPE_HEADER]) as never);
	}

	public onBeforeUpdate(context: IApiAuthorizationPolicySubscriberContext<PatchMinorsLineEntity>) {
		return this.allow(readAllowOptions(LINE_SCOPES, context.headers?.[SCOPE_HEADER]) as never);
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

interface IKeyCase {
	// Status both modes answer, by database.
	expected: Record<TDatabase, number>;
	label: string;
	read: (app: INestApplication) => Promise<string | undefined>;
	scope: string;
	url: (persistence: string) => string;
}

// A key scope in another spelling of the key's type: PATCH answers what SAVE answers. A UUID in another letter case names the row where the column holds a UUID (PostgreSQL), not where it holds text (SQLite), under both modes.
const KEY_CASES: Array<IKeyCase> = [
	{ expected: { postgres: 200, sqlite: 200 }, label: "an integer key named as text", read: readArticleName, scope: "key", url: (persistence: string) => `/patch-minors-articles-${persistence}/${ARTICLE_ID}` },
	{ expected: { postgres: 200, sqlite: 200 }, label: "an integer key named as text with leading zeros", read: readArticleName, scope: "key-padded", url: (persistence: string) => `/patch-minors-articles-${persistence}/${ARTICLE_ID}` },
	{ expected: { postgres: 200, sqlite: 404 }, label: "a UUID key named in upper case", read: readDocumentName, scope: "key", url: (persistence: string) => `/patch-minors-documents-${persistence}/${DOCUMENT_ID}` },
	{ expected: { postgres: 200, sqlite: 404 }, label: "a UUID key named in mixed case", read: readDocumentName, scope: "key-mixed", url: (persistence: string) => `/patch-minors-documents-${persistence}/${DOCUMENT_ID}` },
	{ expected: { postgres: 200, sqlite: 200 }, label: "a composite key whose integer part is named as text", read: readLineName, scope: "key", url: (persistence: string) => `/patch-minors-lines-${persistence}/${LINE_CODE}/${LINE_POSITION}` },
	{ expected: { postgres: 404, sqlite: 404 }, label: "a composite key whose integer part names another row", read: readLineName, scope: "key-other", url: (persistence: string) => `/patch-minors-lines-${persistence}/${LINE_CODE}/${LINE_POSITION}` },
];

/**
 * Reads the stored name of the article.
 * @param {INestApplication} app - Application.
 * @returns {Promise<string | undefined>} The name.
 */
async function readArticleName(app: INestApplication): Promise<string | undefined> {
	return (await app.get<Repository<PatchMinorsArticleEntity>>(getRepositoryToken(PatchMinorsArticleEntity)).findOne({ loadEagerRelations: false, where: { id: ARTICLE_ID } }))?.name;
}

/**
 * Reads the stored name of the document.
 * @param {INestApplication} app - Application.
 * @returns {Promise<string | undefined>} The name.
 */
async function readDocumentName(app: INestApplication): Promise<string | undefined> {
	return (await app.get<Repository<PatchMinorsDocumentEntity>>(getRepositoryToken(PatchMinorsDocumentEntity)).findOneBy({ id: DOCUMENT_ID }))?.name;
}

/**
 * Reads the stored name of the line.
 * @param {INestApplication} app - Application.
 * @returns {Promise<string | undefined>} The name.
 */
async function readLineName(app: INestApplication): Promise<string | undefined> {
	return (await app.get<Repository<PatchMinorsLineEntity>>(getRepositoryToken(PatchMinorsLineEntity)).findOneBy({ code: LINE_CODE, position: LINE_POSITION }))?.name;
}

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
		const entities: Array<new () => object> = [PatchMinorsOperatorEntity, PatchMinorsArticleEntity, PatchMinorsCommentEntity, PatchMinorsDocumentEntity, PatchMinorsLineEntity];

		@Module({
			controllers: [
				createController(PatchMinorsArticleEntity, ARTICLE_ROUTES[0]!.path, ArticlePatchService),
				createController(PatchMinorsArticleEntity, ARTICLE_ROUTES[1]!.path, ArticleSaveService),
				createController(PatchMinorsDocumentEntity, "patch-minors-documents-patch", DocumentPatchService),
				createController(PatchMinorsDocumentEntity, "patch-minors-documents-save", DocumentSaveService),
				createController(PatchMinorsLineEntity, "patch-minors-lines-patch", LinePatchService),
				createController(PatchMinorsLineEntity, "patch-minors-lines-save", LineSaveService),
			],
			imports: [TypeOrmModule.forRoot({ ...started.options, dropSchema: true, entities, logging: false, synchronize: true } as TypeOrmModuleOptions), TypeOrmModule.forFeature(entities), ApiAuthorizationModule.forRoot({ principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user) } }), ApiSubscriberModule],
			providers: [PatchMinorsAuthGuard, PatchMinorsArticlePolicy, PatchMinorsArticleSubscriber, PatchMinorsDocumentPolicy, PatchMinorsLinePolicy, ArticlePatchService, ArticleSaveService, DocumentPatchService, DocumentSaveService, LinePatchService, LineSaveService],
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
		await comments.createQueryBuilder().delete().execute();
		await articles.createQueryBuilder().delete().execute();
		await articles.save({ id: ARTICLE_ID, name: "Original", ownerId: OPERATOR_ID, tenant: TENANT_IN });
		afterErrorPatches.length = 0;
		afterErrors.length = 0;
		getChange.name = undefined;
		await comments.save([
			{ articleId: ARTICLE_ID, id: "comment-1", text: "First" },
			{ articleId: ARTICLE_ID, id: "comment-2", text: "Second" },
		]);
		const documents: Repository<PatchMinorsDocumentEntity> = app.get(getRepositoryToken(PatchMinorsDocumentEntity));
		const lines: Repository<PatchMinorsLineEntity> = app.get(getRepositoryToken(PatchMinorsLineEntity));
		await documents.createQueryBuilder().delete().execute();
		await lines.createQueryBuilder().delete().execute();
		await documents.save({ id: DOCUMENT_ID, name: "Original" });
		await lines.save([
			{ code: LINE_CODE, name: "Original", position: LINE_POSITION },
			{ code: LINE_CODE, name: "Original", position: LINE_POSITION + 1 },
		]);
	}, TEST_TIMEOUT);

	afterAll(async () => {
		await app?.close();
		await stop();
	}, 120_000);

	async function readStoredArticleName(): Promise<string | undefined> {
		return (await articles.findOne({ loadEagerRelations: false, where: { id: ARTICLE_ID } }))?.name;
	}

	describe.each(ARTICLE_ROUTES)("an entity with an eager many-to-one and an eager one-to-many relation in $persistence persistence", ({ path }: { path: string; persistence: EApiFunctionUpdatePersistenceMode }) => {
		it.each([["PATCH"], ["PUT"]])(
			"updates a row inside the scope through %s",
			async (method: string) => {
				const response = await fastify.inject({ headers: { [SCOPE_HEADER]: "in" }, method, payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(200);
				expect(response.json()).toEqual(expect.objectContaining({ id: ARTICLE_ID, name: "Changed" }));
				expect(await readStoredArticleName()).toBe("Changed");
			},
			TEST_TIMEOUT,
		);

		it.each([["PATCH"], ["PUT"]])(
			"updates a row without a scope through %s",
			async (method: string) => {
				const response = await fastify.inject({ method, payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(200);
				expect(await readStoredArticleName()).toBe("Changed");
			},
			TEST_TIMEOUT,
		);

		it.each([["PATCH"], ["PUT"]])(
			"answers not found for a row outside the scope through %s, leaving it unchanged",
			async (method: string) => {
				const response = await fastify.inject({ headers: { [SCOPE_HEADER]: "out" }, method, payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(404);
				expect(response.json()).toEqual(expect.objectContaining({ message: "PATCHMINORSARTICLEENTITY_NOT_FOUND", statusCode: 404 }));
				expect(await readStoredArticleName()).toBe("Original");
			},
			TEST_TIMEOUT,
		);
	});

	describe.each(ARTICLE_ROUTES)("a GET subscriber that changes the read in $persistence persistence", ({ path, persistence }: { path: string; persistence: EApiFunctionUpdatePersistenceMode }) => {
		it.each([["empty-keys"], ["other-key"]])(
			"answers not found when it narrows the read to %s, through the GET and UPDATE error subscribers",
			async (change: string) => {
				getChange.name = change;
				const response = await fastify.inject({ method: "PATCH", payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(404);
				expect(response.json()).toEqual(expect.objectContaining({ message: "PATCHMINORSARTICLEENTITY_NOT_FOUND", statusCode: 404 }));
				expect(afterErrors).toEqual([
					{ function: "get", message: "PATCHMINORSARTICLEENTITY_NOT_FOUND", status: 404 },
					{ function: "update", message: "PATCHMINORSARTICLEENTITY_NOT_FOUND", status: 404 },
				]);
				afterErrors.length = 0;

				const service: { update: (criteria: object, properties: object) => Promise<unknown> } = persistence === EApiFunctionUpdatePersistenceMode.PATCH ? app.get(ArticlePatchService) : app.get(ArticleSaveService);
				await expect(service.update({ id: ARTICLE_ID }, { name: "Changed" })).rejects.toMatchObject({ message: "PATCHMINORSARTICLEENTITY_NOT_FOUND", status: 404 });
				expect(afterErrors.map((entry: { function: string; status?: number }) => [entry.function, entry.status])).toEqual([
					["get", 404],
					["update", 404],
				]);
				expect(await readStoredArticleName()).toBe("Original");
			},
			TEST_TIMEOUT,
		);

		it(
			"updates a row whose read it orders through the eager owner",
			async () => {
				getChange.name = "owner-order";
				const response = await fastify.inject({ method: "PATCH", payload: { name: "Changed" }, url: `/${path}/${ARTICLE_ID}` });

				expect(response.statusCode).toBe(200);
				expect(response.json()).toEqual(expect.objectContaining({ id: ARTICLE_ID, name: "Changed" }));
				expect(await readStoredArticleName()).toBe("Changed");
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

	describe.each(KEY_CASES)("a scope that names $label", ({ expected, read, scope, url }: IKeyCase) => {
		it.each([["PATCH"], ["PUT"]])(
			"answers through %s under PATCH persistence what it answers under SAVE",
			async (method: string) => {
				const answers: Array<number> = [];

				for (const persistence of ["patch", "save"]) {
					const response = await fastify.inject({ headers: { [SCOPE_HEADER]: scope }, method, payload: { name: `Changed-${persistence}` }, url: url(persistence) });

					answers.push(response.statusCode);
					expect(await read(app)).toBe(response.statusCode === 200 ? `Changed-${persistence}` : "Original");
				}

				expect(answers).toEqual([expected[database], expected[database]]);
			},
			TEST_TIMEOUT,
		);
	});

	it(
		"answers a direct PATCH update whose body is a revoked proxy with the refusal, and hands the AFTER_ERROR subscriber no patch",
		async () => {
			const { proxy, revoke } = Proxy.revocable({ name: "Changed" }, {});
			revoke();

			await expect(app.get(ArticlePatchService).update({ id: ARTICLE_ID }, proxy as never)).rejects.toMatchObject({ status: 400 });
			expect(afterErrorPatches).toEqual([{ keys: undefined, properties: undefined }]);
			expect(await readStoredArticleName()).toBe("Original");
		},
		TEST_TIMEOUT,
	);

	it(
		"hands the AFTER_ERROR subscriber a plain copy of a refused direct PATCH body",
		async () => {
			const body: Record<string, unknown> = { name: "Changed", unknownMember: "value" };

			await expect(app.get(ArticlePatchService).update({ id: ARTICLE_ID }, body as never)).rejects.toMatchObject({ status: 400 });
			expect(afterErrorPatches).toEqual([{ keys: ["name", "unknownMember"], properties: body }]);
			expect(afterErrorPatches[0]?.properties).not.toBe(body);
			expect(await readStoredArticleName()).toBe("Original");
		},
		TEST_TIMEOUT,
	);
});
