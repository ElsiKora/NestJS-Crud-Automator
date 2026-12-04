import "reflect-metadata";

import type { HttpException, INestApplication } from "@nestjs/common";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Relation, Repository } from "typeorm";
import type { IApiSubscriberFunctionExecutionContext, IApiSubscriberFunctionExecutionContextData, TApiFunctionGetProperties, TApiSubscriberFunctionBeforeUpdateContext } from "../../src/index";

import { Inject, Injectable, Module } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getRepositoryToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { IsOptional, IsString } from "class-validator";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiFunctionSubscriber, ApiFunctionSubscriberBase, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiServiceObservable, ApiSubscriberModule, EApiDtoType, EApiFunctionTransactionMode, EApiFunctionType, EApiFunctionUpdatePersistenceMode, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

const ARTICLE_ID: string = "article-1";
const OPERATOR_FIRST: string = "operator-first";
const OPERATOR_SECOND: string = "operator-second";
const ARTICLES_PATH: string = "patch-checks-articles";
const EAGER_ARTICLES_PATH: string = "patch-checks-eager-articles";
const COLUMN_REFUSAL: string = "PATCH can write only selected writable physical columns";
const DISABLED = { generation: { isEnabled: false } } as const;

type TDatabase = "postgres" | "sqlite";

const DATABASES: Array<{ database: TDatabase; databaseName: string }> = [
	{ database: "sqlite", databaseName: "SQLite" },
	{ database: "postgres", databaseName: "PostgreSQL" },
];

const describeString: (description: string, exampleValue: string) => PropertyDecorator = (description: string, exampleValue: string): PropertyDecorator =>
	ApiPropertyDescribe({
		description,
		exampleValue,
		format: EApiPropertyStringType.STRING,
		maxLength: 64,
		minLength: 1,
		pattern: "/^.+$/",
		type: EApiPropertyDescribeType.STRING,
	});

@Entity("patch_checks_operators")
class PatchChecksOperatorEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@describeString("id", OPERATOR_FIRST)
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeString("name", "Operator")
	public name!: string;
}

@Entity("patch_checks_articles")
class PatchChecksArticleEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@describeString("id", ARTICLE_ID)
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeString("name", "Article")
	public name!: string;

	@Column({ length: 128, nullable: true, type: "varchar" })
	public contentId?: null | string;

	@ApiPropertyDescribe({ description: "operator", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "operatorId" })
	@ManyToOne(() => PatchChecksOperatorEntity, { nullable: true })
	public operator?: null | Relation<PatchChecksOperatorEntity>;

	@Column({ length: 64, name: "operatorId", nullable: true, type: "varchar" })
	public operatorId?: null | string;
}

@Entity("patch_checks_eager_articles")
class PatchChecksEagerArticleEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@describeString("id", ARTICLE_ID)
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeString("name", "Article")
	public name!: string;

	@Column({ length: 128, nullable: true, type: "varchar" })
	public contentId?: null | string;

	@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => PatchChecksOperatorEntity, { eager: true, nullable: true })
	public owner?: null | Relation<PatchChecksOperatorEntity>;

	@Column({ length: 64, name: "ownerId", nullable: true, type: "varchar" })
	public ownerId?: null | string;
}

/** Body of the PATCH routes: entity columns, plus members a BEFORE subscriber turns into `contentId`. */
class PatchChecksArticleBodyDto {
	@IsOptional()
	@IsString()
	public contentId?: null | string;

	@IsOptional()
	@IsString()
	public description?: string;

	@IsOptional()
	@IsString()
	public name?: string;

	@IsOptional()
	@IsString()
	public operator?: null | string;

	@IsOptional()
	@IsString()
	public sourceLanguage?: string;

	@IsOptional()
	@IsString()
	public unknownMember?: string;
}

/** Body of the eager route, whose relation is `owner`. */
class PatchChecksEagerArticleBodyDto {
	@IsOptional()
	@IsString()
	public description?: string;

	@IsOptional()
	@IsString()
	public name?: string;

	@IsOptional()
	@IsString()
	public owner?: null | string;

	@IsOptional()
	@IsString()
	public sourceLanguage?: string;
}

@Injectable()
@ApiServiceObservable()
@ApiService({
	entity: PatchChecksArticleEntity,
	functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } },
})
class PatchChecksArticleService extends ApiServiceBase<PatchChecksArticleEntity> {
	@InjectRepository(PatchChecksArticleEntity)
	public readonly repository!: Repository<PatchChecksArticleEntity>;
}

@Injectable()
@ApiServiceObservable()
@ApiService({
	entity: PatchChecksEagerArticleEntity,
	functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.MANDATORY } } },
})
class PatchChecksEagerArticleService extends ApiServiceBase<PatchChecksEagerArticleEntity> {
	@InjectRepository(PatchChecksEagerArticleEntity)
	public readonly repository!: Repository<PatchChecksEagerArticleEntity>;
}

/**
 * Authors content from the members `description` and `sourceLanguage`, which are no columns: it takes them out of the patch and writes `contentId`.
 * @param {Record<string, unknown>} patch - Patch the BEFORE subscriber receives.
 * @returns {Record<string, unknown>} The patch it returns.
 */
function authorContent(patch: Record<string, unknown>): Record<string, unknown> {
	const { description, sourceLanguage, ...rest }: Record<string, unknown> = patch;

	if (description === undefined && sourceLanguage === undefined) return patch;

	return { ...rest, contentId: `${String(sourceLanguage)}:${String(description)}` };
}

const updateErrors: Array<{ entity: string; message: string; status: number | undefined }> = [];

@Injectable()
@ApiFunctionSubscriber({ entity: PatchChecksArticleEntity })
class PatchChecksArticleSubscriber extends ApiFunctionSubscriberBase<PatchChecksArticleEntity> {
	public async onAfterErrorUpdate(_context: object, error: Error): Promise<void> {
		updateErrors.push({ entity: "article", message: error.message, status: (error as Partial<HttpException>).getStatus?.() });

		return Promise.resolve();
	}

	public async onBeforeUpdate(context: TApiSubscriberFunctionBeforeUpdateContext<PatchChecksArticleEntity>): Promise<PatchChecksArticleEntity> {
		return Promise.resolve(authorContent(context.result as Record<string, unknown>) as unknown as PatchChecksArticleEntity);
	}
}

@Injectable()
@ApiFunctionSubscriber({ entity: PatchChecksEagerArticleEntity })
class PatchChecksEagerArticleSubscriber extends ApiFunctionSubscriberBase<PatchChecksEagerArticleEntity> {
	public async onAfterErrorUpdate(_context: object, error: Error): Promise<void> {
		updateErrors.push({ entity: "eager", message: error.message, status: (error as Partial<HttpException>).getStatus?.() });

		return Promise.resolve();
	}

	// PATCH needs flat hydration, so the reads of an entity with an eager relation leave it out.
	public async onBeforeGet(context: IApiSubscriberFunctionExecutionContext<PatchChecksEagerArticleEntity, TApiFunctionGetProperties<PatchChecksEagerArticleEntity>, IApiSubscriberFunctionExecutionContextData<PatchChecksEagerArticleEntity>>): Promise<TApiFunctionGetProperties<PatchChecksEagerArticleEntity>> {
		return Promise.resolve({ ...context.result, loadEagerRelations: false });
	}

	public async onBeforeUpdate(context: TApiSubscriberFunctionBeforeUpdateContext<PatchChecksEagerArticleEntity>): Promise<PatchChecksEagerArticleEntity> {
		return Promise.resolve(authorContent(context.result as Record<string, unknown>) as unknown as PatchChecksEagerArticleEntity);
	}
}

@ApiController<PatchChecksArticleEntity>({
	entity: PatchChecksArticleEntity,
	name: "PatchChecksArticles",
	path: ARTICLES_PATH,
	routes: {
		[EApiRouteType.CREATE]: DISABLED,
		[EApiRouteType.DELETE]: DISABLED,
		[EApiRouteType.GET_LIST]: DISABLED,
		[EApiRouteType.PARTIAL_UPDATE]: { dto: { [EApiDtoType.BODY]: PatchChecksArticleBodyDto } },
		[EApiRouteType.UPDATE]: DISABLED,
	},
} as never)
class PatchChecksArticleController {
	public constructor(@Inject(PatchChecksArticleService) public readonly service: PatchChecksArticleService) {}
}

@ApiController<PatchChecksEagerArticleEntity>({
	entity: PatchChecksEagerArticleEntity,
	name: "PatchChecksEagerArticles",
	path: EAGER_ARTICLES_PATH,
	routes: {
		[EApiRouteType.CREATE]: DISABLED,
		[EApiRouteType.DELETE]: DISABLED,
		[EApiRouteType.GET_LIST]: DISABLED,
		[EApiRouteType.PARTIAL_UPDATE]: { dto: { [EApiDtoType.BODY]: PatchChecksEagerArticleBodyDto }, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } },
		[EApiRouteType.UPDATE]: DISABLED,
	},
} as never)
class PatchChecksEagerArticleController {
	public constructor(@Inject(PatchChecksEagerArticleService) public readonly service: PatchChecksEagerArticleService) {}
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

describe.each(DATABASES)("PATCH checks on $databaseName (E2E)", ({ database }: { database: TDatabase; databaseName: string }) => {
	describe("column check after the BEFORE subscribers", () => {
		let app: INestApplication;
		let fastify: { inject: (options: { method: string; payload?: unknown; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
		let articles: Repository<PatchChecksArticleEntity>;
		let eagerArticles: Repository<PatchChecksEagerArticleEntity>;
		let stop: () => Promise<void> = async () => {};

		beforeAll(async () => {
			const started: { options: TypeOrmModuleOptions; stop: () => Promise<void> } = await startDatabase(database);
			stop = started.stop;
			const entities: Array<new () => object> = [PatchChecksOperatorEntity, PatchChecksArticleEntity, PatchChecksEagerArticleEntity];

			@Module({
				controllers: [PatchChecksArticleController, PatchChecksEagerArticleController],
				imports: [TypeOrmModule.forRoot({ ...started.options, dropSchema: true, entities, logging: false, synchronize: true } as TypeOrmModuleOptions), TypeOrmModule.forFeature(entities), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
				providers: [PatchChecksArticleService, PatchChecksArticleSubscriber, PatchChecksEagerArticleService, PatchChecksEagerArticleSubscriber],
			})
			class PatchChecksAppModule {}

			const moduleReference = await Test.createTestingModule({ imports: [PatchChecksAppModule] }).compile();
			app = moduleReference.createNestApplication(new FastifyAdapter());
			await app.init();
			await app.getHttpAdapter().getInstance().ready();
			fastify = app.getHttpAdapter().getInstance();
			articles = app.get(getRepositoryToken(PatchChecksArticleEntity));
			eagerArticles = app.get(getRepositoryToken(PatchChecksEagerArticleEntity));

			await app.get<Repository<PatchChecksOperatorEntity>>(getRepositoryToken(PatchChecksOperatorEntity)).save([
				{ id: OPERATOR_FIRST, name: "First" },
				{ id: OPERATOR_SECOND, name: "Second" },
			]);
		}, 180_000);

		beforeEach(async () => {
			await articles.createQueryBuilder().delete().execute();
			await eagerArticles.createQueryBuilder().delete().execute();
			await articles.save({ contentId: null, id: ARTICLE_ID, name: "Original", operatorId: OPERATOR_FIRST });
			await eagerArticles.save({ contentId: null, id: ARTICLE_ID, name: "Original", ownerId: OPERATOR_FIRST });
			updateErrors.length = 0;
		});

		afterAll(async () => {
			await app?.close();
			await stop();
		}, 60_000);

		async function readArticle(): Promise<{ contentId?: null | string; name?: string; operatorId?: null | string }> {
			const stored: null | PatchChecksArticleEntity = await articles.findOneBy({ id: ARTICLE_ID });

			return { contentId: stored?.contentId, name: stored?.name, operatorId: stored?.operatorId };
		}

		async function readEagerArticle(): Promise<{ contentId?: null | string; name?: string; ownerId?: null | string }> {
			const stored: null | PatchChecksEagerArticleEntity = await eagerArticles.findOne({ loadEagerRelations: false, where: { id: ARTICLE_ID } });

			return { contentId: stored?.contentId, name: stored?.name, ownerId: stored?.ownerId };
		}

		it("writes the column a BEFORE subscriber makes of members that are no column, beside a column of the body", async () => {
			const response = await fastify.inject({ method: "PATCH", payload: { description: "Text", name: "Changed", sourceLanguage: "en" }, url: `/${ARTICLES_PATH}/${ARTICLE_ID}` });

			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual(expect.objectContaining({ id: ARTICLE_ID, name: "Changed" }));
			expect(await readArticle()).toEqual({ contentId: "en:Text", name: "Changed", operatorId: OPERATOR_FIRST });
			expect(updateErrors).toEqual([]);
		});

		it("writes a body that has only the members the BEFORE subscriber takes out", async () => {
			const response = await fastify.inject({ method: "PATCH", payload: { sourceLanguage: "de" }, url: `/${ARTICLES_PATH}/${ARTICLE_ID}` });

			expect(response.statusCode).toBe(200);
			expect(await readArticle()).toEqual({ contentId: "de:undefined", name: "Original", operatorId: OPERATOR_FIRST });
		});

		it("still answers 400 for a member no subscriber takes out that is no column, after the BEFORE subscribers and through the after-error subscribers", async () => {
			const response = await fastify.inject({ method: "PATCH", payload: { description: "Text", name: "Changed", sourceLanguage: "en", unknownMember: "value" }, url: `/${ARTICLES_PATH}/${ARTICLE_ID}` });

			expect(response.statusCode).toBe(400);
			expect(response.json()).toEqual(expect.objectContaining({ message: COLUMN_REFUSAL, statusCode: 400 }));
			expect(updateErrors).toEqual([{ entity: "article", message: COLUMN_REFUSAL, status: 400 }]);
			expect(await readArticle()).toEqual({ contentId: null, name: "Original", operatorId: OPERATOR_FIRST });
		});

		it("still clears a relation sent as null through its join column", async () => {
			const response = await fastify.inject({ method: "PATCH", payload: { description: "Text", operator: null, sourceLanguage: "en" }, url: `/${ARTICLES_PATH}/${ARTICLE_ID}` });

			expect(response.statusCode).toBe(200);
			expect(await readArticle()).toEqual({ contentId: "en:Text", name: "Original", operatorId: null });
		});

		it("still refuses a relation the service receives as a reference, after the BEFORE subscribers", async () => {
			const service: PatchChecksArticleService = app.get(PatchChecksArticleService);

			await expect(service.update({ id: ARTICLE_ID }, { description: "Text", operator: { id: OPERATOR_SECOND } as PatchChecksOperatorEntity, sourceLanguage: "en" } as never)).rejects.toMatchObject({ message: COLUMN_REFUSAL, status: 400 });
			expect(updateErrors).toEqual([{ entity: "article", message: COLUMN_REFUSAL, status: 400 }]);
			expect(await readArticle()).toEqual({ contentId: null, name: "Original", operatorId: OPERATOR_FIRST });
		});

		it("writes the consumed members on an entity with an eager relation, and clears that relation sent as null", async () => {
			const authored = await fastify.inject({ method: "PATCH", payload: { description: "Text", name: "Changed", sourceLanguage: "en" }, url: `/${EAGER_ARTICLES_PATH}/${ARTICLE_ID}` });

			expect(authored.statusCode).toBe(200);
			expect(await readEagerArticle()).toEqual({ contentId: "en:Text", name: "Changed", ownerId: OPERATOR_FIRST });

			const cleared = await fastify.inject({ method: "PATCH", payload: { owner: null, sourceLanguage: "fr" }, url: `/${EAGER_ARTICLES_PATH}/${ARTICLE_ID}` });

			expect(cleared.statusCode).toBe(200);
			expect(await readEagerArticle()).toEqual({ contentId: "fr:undefined", name: "Changed", ownerId: null });
			expect(updateErrors).toEqual([]);
		});
	});
});
