import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Repository } from "typeorm";
import type { TApiServiceProperties } from "../../src/index";

import { Injectable, Module } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getRepositoryToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, Entity, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiFunction, ApiFunctionUpdate, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiFunctionTransactionMode, EApiFunctionType, EApiFunctionUpdatePersistenceMode, EApiPropertyDescribeType, EApiPropertyStringType } from "../../src/index";

const ITEM_ID: string = "item-1";
const STARTUP_MESSAGE_SUFFIX: string = "PATCH persistence needs transaction mode REQUIRED or MANDATORY";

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

@Entity("patch_startup_items")
class PatchStartupItemEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@describeString("id", ITEM_ID)
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeString("name", "Item")
	public name!: string;
}

@Injectable()
@ApiService({
	entity: PatchStartupItemEntity,
	functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } },
})
class PatchStartupItemService extends ApiServiceBase<PatchStartupItemEntity> {
	@InjectRepository(PatchStartupItemEntity)
	public readonly repository!: Repository<PatchStartupItemEntity>;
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

describe.each(DATABASES)("PATCH transaction mode at startup on $databaseName (E2E)", ({ database }: { database: TDatabase; databaseName: string }) => {
	let app: INestApplication | undefined;
	let options: TypeOrmModuleOptions;
	let stop: () => Promise<void> = async () => {};

	beforeAll(async () => {
		const started: { options: TypeOrmModuleOptions; stop: () => Promise<void> } = await startDatabase(database);
		options = started.options;
		stop = started.stop;
	}, 180_000);

	afterAll(async () => {
		await app?.close();
		await stop();
	}, 60_000);

	/**
	 * Declares the module of an application around one service class; the class is declared inside, so a decorator that throws stops the application here.
	 * @param {() => new (...arguments_: Array<never>) => object} declareService - Declares the service class.
	 * @returns {new () => object} The application module.
	 */
	function declareApplication(declareService: () => new (...arguments_: Array<never>) => object): new () => object {
		const service: new (...arguments_: Array<never>) => object = declareService();

		@Module({
			imports: [TypeOrmModule.forRoot({ ...options, dropSchema: true, entities: [PatchStartupItemEntity], logging: false, synchronize: true } as TypeOrmModuleOptions), TypeOrmModule.forFeature([PatchStartupItemEntity]), ApiSubscriberModule],
			providers: [service],
		})
		class PatchStartupModule {}

		return PatchStartupModule;
	}

	it.each([[undefined], [EApiFunctionTransactionMode.SUPPORTS], [EApiFunctionTransactionMode.NONE]])("does not start when an ApiService functions map declares PATCH with transaction mode %s", (mode: EApiFunctionTransactionMode | undefined) => {
		const declare = (): unknown =>
			declareApplication(() => {
				@Injectable()
				// An omitted transaction is accepted from untyped configuration, so the cast keeps that case.
				@ApiService({ entity: PatchStartupItemEntity, functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, ...(mode ? { transaction: { mode } } : {}) } } } as TApiServiceProperties<PatchStartupItemEntity>)
				class PatchStartupMisconfiguredService extends ApiServiceBase<PatchStartupItemEntity> {
					@InjectRepository(PatchStartupItemEntity)
					public readonly repository!: Repository<PatchStartupItemEntity>;
				}

				return PatchStartupMisconfiguredService;
			});

		expect(declare).toThrow(`[NestJS-Crud-Automator] Function "PatchStartupMisconfiguredService.update": ${STARTUP_MESSAGE_SUFFIX}`);
	});

	it("does not start when ApiFunction declares PATCH with transaction mode SUPPORTS", () => {
		const declare = (): unknown =>
			declareApplication(() => {
				@Injectable()
				class PatchStartupFunctionService {
					@InjectRepository(PatchStartupItemEntity)
					public readonly repository!: Repository<PatchStartupItemEntity>;

					@ApiFunction({ entity: PatchStartupItemEntity, persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.SUPPORTS }, type: EApiFunctionType.UPDATE })
					public async rename(_criteria: unknown, _properties: unknown): Promise<PatchStartupItemEntity> {
						return Promise.reject(new Error("not generated"));
					}
				}

				return PatchStartupFunctionService;
			});

		expect(declare).toThrow(`[NestJS-Crud-Automator] Function "PatchStartupFunctionService.rename": ${STARTUP_MESSAGE_SUFFIX}`);
	});

	it("does not start when ApiFunctionUpdate declares PATCH without a transaction mode", () => {
		const declare = (): unknown =>
			declareApplication(() => {
				@Injectable()
				class PatchStartupUpdateService {
					@InjectRepository(PatchStartupItemEntity)
					public readonly repository!: Repository<PatchStartupItemEntity>;

					@ApiFunctionUpdate({ entity: PatchStartupItemEntity, persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH })
					public async update(_criteria: unknown, _properties: unknown): Promise<PatchStartupItemEntity> {
						return Promise.reject(new Error("not generated"));
					}
				}

				return PatchStartupUpdateService;
			});

		expect(declare).toThrow(`[NestJS-Crud-Automator] Function "PatchStartupUpdateService.update": ${STARTUP_MESSAGE_SUFFIX}`);
	});

	it("starts with PATCH in transaction mode REQUIRED and writes the supplied column", async () => {
		const moduleReference = await Test.createTestingModule({ imports: [declareApplication(() => PatchStartupItemService)] }).compile();
		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		const repository: Repository<PatchStartupItemEntity> = app.get(getRepositoryToken(PatchStartupItemEntity));
		await repository.save({ id: ITEM_ID, name: "Original" });

		const updated: PatchStartupItemEntity = await app.get(PatchStartupItemService).update({ id: ITEM_ID }, { name: "Changed" });

		expect(updated).toEqual(expect.objectContaining({ id: ITEM_ID, name: "Changed" }));
		expect(await repository.findOneBy({ id: ITEM_ID })).toEqual(expect.objectContaining({ name: "Changed" }));
	});
});
