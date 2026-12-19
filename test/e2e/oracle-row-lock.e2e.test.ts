import "reflect-metadata";

import type { ExecutionContext, INestApplication } from "@nestjs/common";
import type { IApiPolicyDocumentRecord, IApiPolicyStatement, TApiFunctionUpdateProperties, TApiSubscriberFunctionBeforeUpdateContext } from "../../src/index";
import type { Logger, Relation, Repository } from "typeorm";
import type { IOracleVersion, IStartedOracle } from "./oracle/container";

import { Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, DataSource, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
	ApiAuthorizationModule,
	ApiController,
	ApiControllerSecurable,
	ApiFunctionSubscriber,
	ApiFunctionSubscriberBase,
	ApiFunctionTransactionScope,
	ApiPropertyDescribe,
	ApiService,
	ApiServiceBase,
	ApiServiceObservable,
	ApiSubscriberModule,
	AuthorizationResolveDefaultPrincipal,
	EApiAuthenticationType,
	EApiAuthorizationMode,
	EApiAuthorizationPrincipalType,
	EApiControllerRelationReferenceShape,
	EApiFunctionTransactionMode,
	EApiFunctionType,
	EApiFunctionUpdatePersistenceMode,
	EApiPolicyEffect,
	EApiPolicySourceType,
	EApiPropertyDescribeType,
	EApiPropertyNumberType,
	EApiPropertyStringType,
	EApiRouteType,
} from "../../src/index";
import { ORACLE_FREE_23, ORACLE_TEARDOWN_TIMEOUT, ORACLE_XE_21, oracleConnection, startOracleContainer, stopOracleContainer } from "./oracle/container";

const NAMESPACE: string = "oracle-lock:document";
const POLICY_ID: string = "oracle-lock-policy";
const USER: Record<string, unknown> = { id: "user-1", roles: ["editor"] };
const OPERATOR_FIRST: string = "operator-first";
const OPERATOR_SECOND: string = "operator-second";
// Two operators of one rank, so a WHERE by that rank is not unique
const OPERATOR_THIRD: string = "operator-third";
const OPERATOR_FOURTH: string = "operator-fourth";
const DOCUMENT_FIRST: string = "document-first";
const DOCUMENT_SECOND: string = "document-second";
// A row without an operator: the LEFT JOIN of the nullable relation finds no operator row for it
const DOCUMENT_ORPHAN: string = "document-orphan";
const NOT_FOUND_MESSAGE: string = "OLKDOCUMENTENTITY_NOT_FOUND";
const TEST_TIMEOUT: number = 60_000;

const describeString = (description: string, exampleValue: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue, format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING });

@Entity("olk_operators")
class OlkOperatorEntity {
	@describeString("id", OPERATOR_FIRST)
	@PrimaryColumn({ length: 64, type: "varchar" })
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeString("name", "First")
	public name!: string;

	@ApiPropertyDescribe({ description: "rank", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 100, minimum: 1, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER })
	@Column({ type: "integer" })
	public rank!: number;
}

@Entity("olk_documents")
class OlkDocumentEntity {
	@describeString("id", DOCUMENT_FIRST)
	@PrimaryColumn({ length: 64, type: "varchar" })
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@describeString("name", "Document")
	public name!: string;

	// Nullable, so a condition through it joins the operator with a LEFT JOIN
	@ApiPropertyDescribe({ description: "operator", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "operatorId" })
	@ManyToOne(() => OlkOperatorEntity, { nullable: true })
	public operator?: null | Relation<OlkOperatorEntity>;

	@Column({ length: 64, name: "operatorId", nullable: true, type: "varchar" })
	public operatorId?: null | string;
}

const ENTITIES: Array<new () => unknown> = [OlkOperatorEntity, OlkDocumentEntity];

@Injectable()
@ApiServiceObservable()
@ApiService({ entity: OlkDocumentEntity, functions: { [EApiFunctionType.UPDATE]: { transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } } })
class OlkSaveService extends ApiServiceBase<OlkDocumentEntity> {
	@InjectRepository(OlkDocumentEntity)
	public readonly repository!: Repository<OlkDocumentEntity>;
}

@Injectable()
@ApiServiceObservable()
@ApiService({ entity: OlkDocumentEntity, functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } } })
class OlkPatchService extends ApiServiceBase<OlkDocumentEntity> {
	@InjectRepository(OlkDocumentEntity)
	public readonly repository!: Repository<OlkDocumentEntity>;
}

@Injectable()
@ApiService({ entity: OlkOperatorEntity })
class OlkOperatorService extends ApiServiceBase<OlkOperatorEntity> {
	@InjectRepository(OlkOperatorEntity)
	public readonly repository!: Repository<OlkOperatorEntity>;
}

/**
 * Whether the function subscriber scopes every update to rows of the operator named "First", through the nullable relation.
 */
class OlkState {
	public static hasRelationCondition: boolean = false;

	public static statements: Array<IApiPolicyStatement> = [];
}

@Injectable()
@ApiFunctionSubscriber({ entity: OlkDocumentEntity })
class OlkFunctionSubscriber extends ApiFunctionSubscriberBase<OlkDocumentEntity> {
	public async onBeforeUpdate(context: TApiSubscriberFunctionBeforeUpdateContext<OlkDocumentEntity>): Promise<TApiFunctionUpdateProperties<OlkDocumentEntity> | undefined> {
		if (OlkState.hasRelationCondition) context.DATA.addCondition({ operator: { name: "First" } });

		return undefined;
	}
}

/**
 * Records the SQL a request runs while recording is on.
 */
class OlkQueryRecorder implements Logger {
	public static isRecording: boolean = false;

	public static queries: Array<string> = [];

	public log(): void {}

	public logMigration(): void {}

	public logQuery(query: string): void {
		if (OlkQueryRecorder.isRecording) OlkQueryRecorder.queries.push(query);
	}

	public logQueryError(): void {}

	public logQuerySlow(): void {}

	public logSchemaBuild(): void {}
}

@Injectable()
class OlkGuard {
	public canActivate(context: ExecutionContext): boolean {
		context.switchToHttp().getRequest<{ user?: unknown }>().user = USER;

		return true;
	}
}

const DISABLED = { generation: { isEnabled: false } } as const;
const authentication = { guard: OlkGuard, type: EApiAuthenticationType.USER } as never;
const SECURED = { security: { authentication } } as const;
const WRITES_ONLY = { [EApiRouteType.CREATE]: DISABLED, [EApiRouteType.DELETE]: DISABLED, [EApiRouteType.GET]: DISABLED, [EApiRouteType.GET_LIST]: DISABLED } as const;

@ApiController<OlkDocumentEntity>({ entity: OlkDocumentEntity, name: "OlkSaveDocuments", path: "olk-save", routes: WRITES_ONLY })
class OlkSaveController {
	public constructor(@Inject(OlkSaveService) public readonly service: OlkSaveService) {}
}

@ApiController<OlkDocumentEntity>({ entity: OlkDocumentEntity, name: "OlkPatchDocuments", path: "olk-patch", routes: WRITES_ONLY })
class OlkPatchController {
	public constructor(@Inject(OlkPatchService) public readonly service: OlkPatchService) {}
}

@ApiControllerSecurable()
@ApiController<OlkDocumentEntity>({
	authorization: {
		defaultMode: EApiAuthorizationMode.IAM,
		policyNamespace: NAMESPACE,
		resourceDefinition: {
			entity: OlkDocumentEntity,
			fields: [
				{ isFilterable: true, path: "resource.id", queryPath: "id" },
				{ isFilterable: true, path: "resource.operatorRank", queryPath: "operator.rank" },
			],
			namespace: NAMESPACE,
			resourcePath: `${NAMESPACE}/{id}`,
			resourceType: NAMESPACE,
		},
	},
	entity: OlkDocumentEntity,
	name: "OlkScopedDocuments",
	path: "olk-scoped",
	routes: { ...WRITES_ONLY, [EApiRouteType.PARTIAL_UPDATE]: SECURED, [EApiRouteType.UPDATE]: SECURED },
} as never)
class OlkScopedController {
	public constructor(@Inject(OlkPatchService) public readonly service: OlkPatchService) {}
}

const LOCKED_OPERATOR = { relations: { request: { load: { include: { operator: true }, locks: { operator: { mode: "pessimistic_write" } } }, reference: { shape: EApiControllerRelationReferenceShape.SCALAR } } }, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } as const;

@ApiController<OlkDocumentEntity>({
	entity: OlkDocumentEntity,
	name: "OlkLockedDocuments",
	path: "olk-locked",
	routes: { [EApiRouteType.CREATE]: LOCKED_OPERATOR, [EApiRouteType.DELETE]: DISABLED, [EApiRouteType.GET]: DISABLED, [EApiRouteType.GET_LIST]: DISABLED, [EApiRouteType.PARTIAL_UPDATE]: LOCKED_OPERATOR, [EApiRouteType.UPDATE]: LOCKED_OPERATOR },
} as never)
class OlkLockedController {
	public constructor(
		@Inject(OlkSaveService) public readonly service: OlkSaveService,
		@Inject(OlkOperatorService) public readonly operatorService: OlkOperatorService,
	) {}
}

// Oracle lowers IAM scopes with the portable dialect, whose String equality fails closed; a Numeric comparison on an integer column compiles, through the relation
const ALLOW_FIRST_RANK: Array<IApiPolicyStatement> = [{ Action: [`${NAMESPACE}:*`], Condition: { NumericEquals: { "resource.operatorRank": "1" } }, Effect: EApiPolicyEffect.ALLOW, Resource: [`${NAMESPACE}/*`] }];

type TVerb = "PATCH" | "PUT";

const VERBS: Array<TVerb> = ["PATCH", "PUT"];

/**
 * Tells whether a statement reads an operator row FOR UPDATE without a row limit, which Oracle Database before 23ai refuses with ORA-02014.
 * @param {string} query - SQL statement the logger recorded
 * @returns {boolean} Whether the statement is the locked read of a request relation
 */
function isLockedOperatorRead(query: string): boolean {
	return /"olk_operators"/u.test(query) && /\bFOR UPDATE\s*$/u.test(query.trim()) && !/\bFETCH\b/u.test(query);
}

// 23ai reads `FETCH NEXT ... ROWS ONLY FOR UPDATE`, which the releases before it refuse with ORA-02014, so both run.
const VERSIONS: Array<{ name: string; oracle: IStartedOracle | undefined }> = [];

for (const version of [ORACLE_FREE_23, ORACLE_XE_21] satisfies Array<IOracleVersion>) {
	VERSIONS.push({ name: version.name, oracle: await startOracleContainer(version) });
}

describe.each(VERSIONS)("row locks of generated writes on $name (E2E)", ({ oracle }: { name: string; oracle: IStartedOracle | undefined }) => {
	if (!oracle) {
		it.skip("needs a running container", () => {});

		return;
	}

	let app: INestApplication | undefined;
	let fastify: { inject: (options: { method: string; payload?: unknown; url: string }) => Promise<{ body: string; statusCode: number }> };
	let repository: Repository<OlkDocumentEntity>;

	const readStored = async (): Promise<Array<{ id: string; name: string; operatorId?: null | string }>> => (await repository.find({ order: { id: "ASC" } })).map(({ id, name, operatorId }: OlkDocumentEntity) => ({ id, name, operatorId }));

	const STORED: Array<{ id: string; name: string; operatorId: null | string }> = [
		{ id: DOCUMENT_FIRST, name: "Original", operatorId: OPERATOR_FIRST },
		{ id: DOCUMENT_ORPHAN, name: "Original", operatorId: null },
		{ id: DOCUMENT_SECOND, name: "Original", operatorId: OPERATOR_SECOND },
	];

	/**
	 * Sends a generated write and records the SQL it runs.
	 * @param {string} method - HTTP method.
	 * @param {string} url - Path of the route.
	 * @param {Record<string, unknown>} payload - Body.
	 * @returns {Promise<{ body: string; queries: Array<string>; statusCode: number }>} The response and its SQL.
	 */
	const send = async (method: string, url: string, payload: Record<string, unknown>): Promise<{ body: string; queries: Array<string>; statusCode: number }> => {
		OlkQueryRecorder.queries = [];
		OlkQueryRecorder.isRecording = true;

		try {
			const response: { body: string; statusCode: number } = await fastify.inject({ method, payload, url });

			return { ...response, queries: [...OlkQueryRecorder.queries] };
		} finally {
			OlkQueryRecorder.isRecording = false;
		}
	};

	// A body that names the same operator a PUT keeps
	const body = (verb: TVerb, name: string, operator: string = OPERATOR_FIRST): Record<string, unknown> => (verb === "PUT" ? { name, operator } : { name });

	/**
	 * Expects the write to have read its row with a pessimistic lock through a join, as Oracle accepts it.
	 * @param {Array<string>} queries - SQL of the request.
	 */
	const expectLockedJoin = (queries: Array<string>): void => {
		expect(
			queries.some((query: string): boolean => /\bJOIN\b/u.test(query) && /\bFOR UPDATE\s*$/u.test(query.trim())),
			queries.join("\n"),
		).toBe(true);
	};

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [OlkSaveController, OlkPatchController, OlkScopedController, OlkLockedController],
			imports: [
				TypeOrmModule.forRoot({ ...oracleConnection(oracle, ENTITIES), logger: new OlkQueryRecorder() }),
				TypeOrmModule.forFeature(ENTITIES),
				ApiAuthorizationModule.forRoot({
					iam: {
						attachmentSources: [{ getAttachments: async () => await Promise.resolve({ attachments: [{ policyId: POLICY_ID, principalId: String(USER.id), principalType: EApiAuthorizationPrincipalType.USER }], boundaries: [] }) }],
						documentSources: [{ getDocumentsByIds: async (ids: ReadonlyArray<string>): Promise<ReadonlyArray<IApiPolicyDocumentRecord>> => await Promise.resolve(ids.includes(POLICY_ID) ? [{ document: { Statement: OlkState.statements, Version: "2012-10-17" }, id: POLICY_ID, namespace: NAMESPACE, sourceType: EApiPolicySourceType.DATABASE, version: "1" }] : []) }],
					},
					principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user as never) },
				} as never),
				ApiSubscriberModule,
			],
			providers: [OlkGuard, OlkSaveService, OlkPatchService, OlkOperatorService, OlkFunctionSubscriber],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		await app.init();
		fastify = app.getHttpAdapter().getInstance() as typeof fastify;
		repository = app.get(OlkSaveService).repository;

		await app.get(OlkOperatorService).repository.save([
			{ id: OPERATOR_FIRST, name: "First", rank: 1 },
			{ id: OPERATOR_SECOND, name: "Second", rank: 2 },
			{ id: OPERATOR_THIRD, name: "Third", rank: 3 },
			{ id: OPERATOR_FOURTH, name: "Fourth", rank: 3 },
		]);
	}, 120_000);

	beforeEach(async () => {
		OlkState.hasRelationCondition = false;
		OlkState.statements = ALLOW_FIRST_RANK;
		await repository.createQueryBuilder().delete().execute();
		await repository.save(STORED.map((row: { id: string; name: string; operatorId: null | string }) => ({ ...row })));
	}, TEST_TIMEOUT);

	afterAll(async () => {
		await app?.close();
		await stopOracleContainer(oracle);
	}, ORACLE_TEARDOWN_TIMEOUT);

	describe.each(["olk-save", "olk-patch"])("a function subscriber condition through a nullable relation (%s)", (path: string) => {
		it.each(VERBS)(
			"%s writes a row the condition keeps, reading it FOR UPDATE through the LEFT JOIN",
			async (verb: TVerb) => {
				OlkState.hasRelationCondition = true;
				const response = await send(verb, `/${path}/${DOCUMENT_FIRST}`, body(verb, "Changed"));

				expect(response.statusCode, response.body).toBe(200);
				expectLockedJoin(response.queries);
				expect((await readStored()).find((row) => row.id === DOCUMENT_FIRST)?.name).toBe("Changed");
			},
			TEST_TIMEOUT,
		);

		it.each(VERBS)(
			"%s answers 404 for a row the condition excludes, and for a row without the related row, and writes nothing",
			async (verb: TVerb) => {
				OlkState.hasRelationCondition = true;

				for (const id of [DOCUMENT_SECOND, DOCUMENT_ORPHAN]) {
					const response = await send(verb, `/${path}/${id}`, body(verb, "Changed", id === DOCUMENT_SECOND ? OPERATOR_SECOND : OPERATOR_FIRST));

					expect(response.statusCode, response.body).toBe(404);
					expect(JSON.parse(response.body)).toMatchObject({ message: NOT_FOUND_MESSAGE, statusCode: 404 });
				}

				expect(await readStored()).toEqual(STORED);
			},
			TEST_TIMEOUT,
		);
	});

	describe("an IAM scope through a nullable relation", () => {
		it.each(VERBS)(
			"%s writes a row the scope keeps, reading it FOR UPDATE through the LEFT JOIN",
			async (verb: TVerb) => {
				const response = await send(verb, `/olk-scoped/${DOCUMENT_FIRST}`, body(verb, "Changed"));

				expect(response.statusCode, response.body).toBe(200);
				expectLockedJoin(response.queries);
				expect((await readStored()).find((row) => row.id === DOCUMENT_FIRST)?.name).toBe("Changed");
			},
			TEST_TIMEOUT,
		);

		it.each(VERBS)(
			"%s refuses a row out of the scope and writes nothing",
			async (verb: TVerb) => {
				const response = await send(verb, `/olk-scoped/${DOCUMENT_SECOND}`, body(verb, "Changed", OPERATOR_SECOND));

				expect(response.statusCode, response.body).toBe(404);
				expect(JSON.parse(response.body)).toMatchObject({ message: NOT_FOUND_MESSAGE, statusCode: 404 });
				expect(await readStored()).toEqual(STORED);
			},
			TEST_TIMEOUT,
		);
	});

	describe("a locked request relation", () => {
		it.each(VERBS)(
			"%s locks the related row it names and writes",
			async (verb: TVerb) => {
				const response = await send(verb, `/olk-locked/${DOCUMENT_SECOND}`, verb === "PUT" ? { name: "Changed", operator: OPERATOR_FIRST } : { operator: OPERATOR_FIRST });

				expect(response.statusCode, response.body).toBe(200);
				expect(
					response.queries.some((query: string): boolean => isLockedOperatorRead(query)),
					response.queries.join("\n"),
				).toBe(true);
				expect((await readStored()).find((row) => row.id === DOCUMENT_SECOND)?.operatorId).toBe(OPERATOR_FIRST);
			},
			TEST_TIMEOUT,
		);

		it(
			"POST locks the related row it names and creates",
			async () => {
				const response = await send("POST", "/olk-locked", { id: "document-new", name: "Created", operator: OPERATOR_SECOND });

				expect(response.statusCode, response.body).toBe(201);
				expect(
					response.queries.some((query: string): boolean => isLockedOperatorRead(query)),
					response.queries.join("\n"),
				).toBe(true);
				expect((await readStored()).find((row) => row.id === "document-new")).toEqual({ id: "document-new", name: "Created", operatorId: OPERATOR_SECOND });
			},
			TEST_TIMEOUT,
		);
	});
	describe("a locked ApiService.get", () => {
		const WRITE_LOCK = { mode: "pessimistic_write" } as const;

		/**
		 * Tries to lock each row from a connection of its own, without waiting, and tells which rows another transaction holds.
		 * @param {string} table - Table of the rows.
		 * @param {Array<string>} ids - Primary keys of the rows.
		 * @returns {Promise<Array<string>>} Keys of the rows another transaction holds; every other row this connection could lock.
		 */
		const readHeldRows = async (table: string, ids: Array<string>): Promise<Array<string>> => {
			const runner = app!.get(DataSource).createQueryRunner();
			const held: Array<string> = [];

			await runner.connect();

			try {
				for (const id of ids) {
					await runner.startTransaction();

					try {
						await runner.query(`SELECT "id" FROM "${table}" WHERE "id" = :1 FOR UPDATE NOWAIT`, [id]);
					} catch (error: unknown) {
						// ORA-00054: the row is locked by another transaction
						if (!(error instanceof Error && error.message.includes("ORA-00054"))) throw error;
						held.push(id);
					} finally {
						await runner.rollbackTransaction();
					}
				}
			} finally {
				await runner.release();
			}

			return held;
		};

		it(
			"locks only the row it answers of a non-unique WHERE without joins, so another transaction still locks the other matches",
			async () => {
				const matches: Array<string> = [OPERATOR_SECOND, OPERATOR_THIRD, OPERATOR_FOURTH];
				OlkQueryRecorder.queries = [];
				OlkQueryRecorder.isRecording = true;

				try {
					await ApiFunctionTransactionScope.runWithDataSource(app!.get(DataSource), { name: "olk-locked-get" }, async () => {
						const locked: OlkOperatorEntity = await app!.get(OlkOperatorService).get({ lock: WRITE_LOCK, where: [{ rank: 3 }, { id: OPERATOR_SECOND }] });

						expect(matches).toContain(locked.id);
						expect(await readHeldRows("olk_operators", matches)).toEqual([locked.id]);
					});
				} finally {
					OlkQueryRecorder.isRecording = false;
				}

				expect(
					OlkQueryRecorder.queries.some((query: string): boolean => /\bROWNUM <= 1 FOR UPDATE$/u.test(query.trim())),
					OlkQueryRecorder.queries.join("\n"),
				).toBe(true);
				expect(await readHeldRows("olk_operators", matches)).toEqual([]);
			},
			TEST_TIMEOUT,
		);

		it(
			"locks only the row it answers of a non-unique WHERE through a join, so another transaction still locks the other matches",
			async () => {
				const matches: Array<string> = [DOCUMENT_FIRST, DOCUMENT_SECOND];

				await ApiFunctionTransactionScope.runWithDataSource(app!.get(DataSource), { name: "olk-locked-joined-get" }, async () => {
					const locked: OlkDocumentEntity = await app!.get(OlkSaveService).get({ lock: WRITE_LOCK, where: [{ operator: { rank: 1 } }, { operator: { rank: 2 } }] });

					expect(matches).toContain(locked.id);
					expect(await readHeldRows("olk_documents", matches)).toEqual([locked.id]);
				});

				expect(await readHeldRows("olk_documents", matches)).toEqual([]);
			},
			TEST_TIMEOUT,
		);
	});
});
