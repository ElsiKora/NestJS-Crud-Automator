import "reflect-metadata";

import type { ExecutionContext, INestApplication, Type } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSource, Logger, Repository } from "typeorm";
import type { IApiAuthorizationPrincipal, IApiPolicyDocumentRecord } from "../../src/index";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, Entity, JoinColumn, JoinTable, ManyToMany, ManyToOne, PrimaryColumn, type Relation } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
	ApiAuthorizationModule,
	ApiController,
	ApiControllerSecurable,
	ApiPropertyDescribe,
	ApiService,
	ApiServiceBase,
	ApiSubscriberModule,
	AuthorizationResolveDefaultPrincipal,
	EApiAuthenticationType,
	EApiAuthorizationMode,
	EApiAuthorizationPrincipalType,
	EApiControllerGetListQueryFilterMissingBehavior,
	EApiControllerGetListQueryUnlistedFields,
	EApiControllerRelationReferenceShape,
	EApiControllerRequestTarget,
	EApiPolicyEffect,
	EApiPolicySourceType,
	EApiPropertyDateIdentifier,
	EApiPropertyDateType,
	EApiPropertyDescribeType,
	EApiPropertyStringType,
	EApiRouteType,
	EFilterOperation,
	EFilterOrderDirection,
} from "../../src/index";

const ACCOUNT_ID: string = "a1000000-0000-4000-8000-000000000001";
const LEDGER_ONE: { createdAt: string; id: string } = { createdAt: "2026-12-18T10:00:00.123Z", id: "b1000000-0000-4000-8000-000000000001" };
const LEDGER_TWO: { createdAt: string; id: string } = { createdAt: "2026-12-18T11:00:00.456Z", id: "b1000000-0000-4000-8000-000000000002" };
const FULL_ENTRY: string = "c1000000-0000-4000-8000-000000000001";
const EMPTY_ENTRY: string = "c1000000-0000-4000-8000-000000000002";
const USER: Record<string, unknown> = { id: "ledger-user" };
const PRINCIPAL: IApiAuthorizationPrincipal = AuthorizationResolveDefaultPrincipal(USER as never);

const DISABLED = { generation: { isEnabled: false } } as const;
const OBJECT_REFERENCE = { shape: EApiControllerRelationReferenceShape.OBJECT } as const;
const AMOUNT_DESCRIBE = { description: "amount", exampleValue: "10", format: EApiPropertyStringType.STRING, maxLength: 16, minLength: 1, pattern: "/^[0-9]+$/", type: EApiPropertyDescribeType.STRING } as const;
const NAME_DESCRIBE = { description: "name", exampleValue: "entry", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[a-z]+$/", type: EApiPropertyDescribeType.STRING } as const;

interface IFixture {
	controllers: Array<Type<unknown>>;
	createRefused: (name: string, reference: Record<string, unknown>) => Type<unknown>;
	entities: Array<Type<unknown>>;
	entry: Type<unknown>;
	providers: Array<Type<unknown>>;
}

/**
 * Builds the entities and controllers of one database, whose instant column type differs.
 * A ledger is keyed by (id, createdAt); an account by id alone, as in Core.
 * @param {boolean} isPostgres - Whether the fixture runs on PostgreSQL.
 * @returns {IFixture} Fixture classes.
 */
function createFixture(isPostgres: boolean): IFixture {
	const instantType: string = isPostgres ? "timestamptz" : "datetime";
	const suffix: string = isPostgres ? "pg" : "sqlite";

	@Entity(`e2e_composite_reference_accounts_${suffix}`)
	class CompositeReferenceAccountEntity {
		@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
		@PrimaryColumn({ type: "uuid" })
		public id!: string;

		@ApiPropertyDescribe(NAME_DESCRIBE)
		@Column({ type: "varchar" })
		public name!: string;
	}

	@Entity(`e2e_composite_reference_ledgers_${suffix}`)
	class CompositeReferenceLedgerEntity {
		@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
		@PrimaryColumn({ type: "uuid" })
		public id!: string;

		@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
		@PrimaryColumn({ precision: 3, type: instantType as never })
		public createdAt!: Date;

		@ApiPropertyDescribe(AMOUNT_DESCRIBE)
		@Column({ type: "varchar" })
		public amount!: string;
	}

	@Entity(`e2e_composite_reference_entries_${suffix}`)
	class CompositeReferenceEntryEntity {
		@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
		@PrimaryColumn({ type: "uuid" })
		public id!: string;

		@ApiPropertyDescribe(NAME_DESCRIBE)
		@Column({ type: "varchar" })
		public name!: string;

		@ApiPropertyDescribe({ description: "account", type: EApiPropertyDescribeType.RELATION })
		@ManyToOne(() => CompositeReferenceAccountEntity, { nullable: true })
		public account?: null | Relation<CompositeReferenceAccountEntity>;

		@ApiPropertyDescribe({ description: "ledger", type: EApiPropertyDescribeType.RELATION })
		@ManyToOne(() => CompositeReferenceLedgerEntity, { nullable: true })
		@JoinColumn([
			{ name: "ledgerId", referencedColumnName: "id" },
			{ name: "ledgerCreatedAt", referencedColumnName: "createdAt" },
		])
		public ledger?: null | Relation<CompositeReferenceLedgerEntity>;

		@ApiPropertyDescribe({ description: "eager ledger", type: EApiPropertyDescribeType.RELATION })
		@ManyToOne(() => CompositeReferenceLedgerEntity, { eager: true, nullable: true })
		@JoinColumn([
			{ name: "eagerLedgerId", referencedColumnName: "id" },
			{ name: "eagerLedgerCreatedAt", referencedColumnName: "createdAt" },
		])
		public eagerLedger?: null | Relation<CompositeReferenceLedgerEntity>;

		@ApiPropertyDescribe({ description: "ledgers", type: EApiPropertyDescribeType.RELATION })
		@ManyToMany(() => CompositeReferenceLedgerEntity)
		@JoinTable({ name: `e2e_composite_reference_entry_ledgers_${suffix}` })
		public ledgers?: Array<CompositeReferenceLedgerEntity>;
	}

	@Injectable()
	@ApiService({ entity: CompositeReferenceEntryEntity })
	class CompositeReferenceEntryService extends ApiServiceBase<CompositeReferenceEntryEntity> {
		@InjectRepository(CompositeReferenceEntryEntity)
		public readonly repository!: Repository<CompositeReferenceEntryEntity>;
	}

	@Injectable()
	class CompositeReferenceGuard {
		public canActivate(context: ExecutionContext): boolean {
			context.switchToHttp().getRequest<{ user?: unknown }>().user = USER;

			return true;
		}
	}

	const createController = (name: string, path: string, routes: Record<string, unknown>, decorate?: (target: Type<unknown>) => void, extra: Record<string, unknown> = {}): Type<unknown> => {
		const controller: Type<{ service: CompositeReferenceEntryService }> = {
			[`${name}Controller`]: class {
				public readonly service!: CompositeReferenceEntryService;
			},
		}[`${name}Controller`] as Type<{ service: CompositeReferenceEntryService }>;

		Inject(CompositeReferenceEntryService)(controller.prototype as object, "service");
		decorate?.(controller);

		return ApiController<CompositeReferenceEntryEntity>({
			entity: CompositeReferenceEntryEntity,
			name,
			path,
			...extra,
			routes: { [EApiRouteType.CREATE]: DISABLED, [EApiRouteType.DELETE]: DISABLED, [EApiRouteType.GET]: DISABLED, [EApiRouteType.GET_LIST]: DISABLED, [EApiRouteType.PARTIAL_UPDATE]: DISABLED, [EApiRouteType.UPDATE]: DISABLED, ...routes },
		} as never)(controller) as Type<unknown>;
	};

	const listQuery = (fields: Record<string, unknown>): Record<string, unknown> => ({
		[EApiControllerRequestTarget.QUERY]: {
			filter: { fields, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
			order: { fields: {}, tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: "id" }], unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
		},
	});

	const included = { relations: { response: { load: { include: { account: true, ledger: true, ledgers: true } }, reference: OBJECT_REFERENCE } } };
	const authentication = { guard: CompositeReferenceGuard, type: EApiAuthenticationType.USER } as never;

	const controllers: Array<Type<unknown>> = [
		// Join-column read for account and ledger, a join for ledgers, and the eager ledger outside the include.
		createController("CompositeReferenceEntries", "composite-entries", { [EApiRouteType.GET]: included, [EApiRouteType.GET_LIST]: { ...included, request: listQuery({ "ledger.id": { allowedOperations: [EFilterOperation.EQ], isEnabled: true } }) } }),
		// An object include keeps the join.
		createController("CompositeReferenceJoined", "composite-entries-joined", { [EApiRouteType.GET]: { relations: { response: { load: { include: { account: {}, ledger: {} } }, reference: OBJECT_REFERENCE } } } }),
		// A required EQ filter over a relation the list publishes as a composite reference still starts.
		createController("CompositeReferenceRequired", "composite-entries-required", { [EApiRouteType.GET_LIST]: { relations: { response: { load: { include: { ledger: true } }, reference: OBJECT_REFERENCE } }, request: listQuery({ "ledger.amount": { allowedOperations: [EFilterOperation.EQ], isEnabled: true, missingBehavior: EApiControllerGetListQueryFilterMissingBehavior.REJECT } }) } }),
		// IAM scopes the rows by a column of the ledger the route publishes as its reference.
		createController(
			"CompositeReferenceScoped",
			"composite-entries-scoped",
			{ [EApiRouteType.GET]: { ...included, security: { authentication } }, [EApiRouteType.GET_LIST]: { ...included, security: { authentication } } },
			(target: Type<unknown>): void => {
				ApiControllerSecurable()(target);
			},
			{
				authorization: {
					defaultMode: EApiAuthorizationMode.IAM,
					policyNamespace: "ledger:entry",
					resourceDefinition: { entity: CompositeReferenceEntryEntity, fields: [{ isFilterable: true, path: "resource.ledger.amount", queryPath: "ledger.amount" }], namespace: "ledger:entry", resourcePath: "ledger:entry/{id}", resourceType: "ledger:entry" },
				},
			},
		),
	];

	return {
		controllers,
		createRefused: (name: string, reference: Record<string, unknown>): Type<unknown> => createController(name, `refused-${name}`, { [EApiRouteType.GET]: { relations: { response: { load: { include: { ledger: true } }, reference } } } }),
		entities: [CompositeReferenceAccountEntity, CompositeReferenceLedgerEntity, CompositeReferenceEntryEntity],
		entry: CompositeReferenceEntryEntity,
		providers: [CompositeReferenceEntryService, CompositeReferenceGuard],
	};
}

type TSchema = Record<string, unknown>;

/**
 * Follows `$ref` and single-member `allOf` wrappers to the schema object they name.
 * @param {OpenAPIObject} document - OpenAPI document.
 * @param {TSchema | undefined} schema - Schema or reference.
 * @returns {TSchema} The resolved schema, carrying `nullable` from its wrapper.
 */
function resolve(document: OpenAPIObject, schema: TSchema | undefined): TSchema {
	if (!schema) {
		return {};
	}

	if (typeof schema.$ref === "string") {
		return resolve(document, document.components?.schemas?.[schema.$ref.split("/").pop() as string] as TSchema);
	}

	const allOf: Array<TSchema> | undefined = schema.allOf as Array<TSchema> | undefined;

	if (allOf?.length === 1) {
		return { ...resolve(document, allOf[0]), nullable: schema.nullable };
	}

	return schema;
}

describe.each([
	{ databaseName: "SQLite", isPostgres: false },
	{ databaseName: "PostgreSQL", isPostgres: true },
])("references to a target with a composite primary key on $databaseName (E2E)", ({ isPostgres }: { databaseName: string; isPostgres: boolean }) => {
	const fixture: IFixture = createFixture(isPostgres);
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer | undefined;
	let document: OpenAPIObject;
	const statements: Array<string> = [];
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ body: string; json: () => unknown; statusCode: number }> };

	const logger: Logger = {
		log: (): void => undefined,
		logMigration: (): void => undefined,
		logQuery: (query: string): void => {
			statements.push(query);
		},
		logQueryError: (): void => undefined,
		logQuerySlow: (): void => undefined,
		logSchemaBuild: (): void => undefined,
	};

	const typeOrmOptions = (): TypeOrmModuleOptions => (container ? { dropSchema: true, entities: fixture.entities, logger, synchronize: true, type: "postgres", url: container.getConnectionUri() } : { database: ":memory:", dropSchema: true, entities: fixture.entities, logger, synchronize: true, type: "better-sqlite3" });

	/**
	 * Reads a route and returns the SELECT statements it ran.
	 * @param {string} url - Route URL.
	 * @returns {Promise<Array<string>>} Statements that read rows.
	 */
	const selects = async (url: string): Promise<Array<string>> => {
		statements.length = 0;
		await read(url);

		return statements.filter((statement: string): boolean => statement.trimStart().toUpperCase().startsWith("SELECT"));
	};

	const read = async (url: string): Promise<Record<string, unknown>> => {
		const response = await fastify.inject({ method: "GET", url });

		expect(response.statusCode, response.body).toBe(HttpStatus.OK);

		return response.json() as Record<string, unknown>;
	};

	/**
	 * Reads the schema of a relation property of the 200 response of an operation, unwrapping a list envelope.
	 * @param {string} path - OpenAPI path.
	 * @param {string} name - Relation property.
	 * @returns {TSchema} Property schema, with `required` telling whether the item requires it.
	 */
	const relationSchema = (path: string, name: string): TSchema => {
		const content: TSchema = (document.paths[path]?.get?.responses?.["200"] as unknown as { content: Record<string, { schema: TSchema }> }).content["application/json"]!.schema;
		let item: TSchema = resolve(document, content);

		if ((item.properties as Record<string, TSchema> | undefined)?.items) {
			item = resolve(document, ((item.properties as Record<string, TSchema>).items as TSchema).items as TSchema);
		}

		const property: TSchema = (item.properties as Record<string, TSchema>)[name]!;

		return { ...property, required: ((item.required as Array<string> | undefined) ?? []).includes(name) };
	};

	/**
	 * Describes a reference schema by what the wire must match: its keys, the keys it requires, and the type of each.
	 * @param {TSchema} schema - Property schema of a reference, or the items schema of an array of them.
	 * @returns {{ keys: Array<string>; required: Array<string>; types: Record<string, unknown> }} Keys, required keys and their type and format.
	 */
	const referenceShape = (schema: TSchema): { keys: Array<string>; required: Array<string>; types: Record<string, unknown> } => {
		const object: TSchema = resolve(document, schema);
		const properties: Record<string, TSchema> = (object.properties as Record<string, TSchema> | undefined) ?? {};

		return {
			keys: Object.keys(properties).toSorted(),
			required: ((object.required as Array<string> | undefined) ?? []).toSorted(),
			types: Object.fromEntries(Object.entries(properties).map(([key, value]: [string, TSchema]): [string, unknown] => [key, `${String(value.type)}:${String(value.format)}`])),
		};
	};

	beforeAll(async () => {
		if (isPostgres) {
			container = await new PostgreSqlContainer("postgres:17-alpine").start();
		}

		const moduleReference = await Test.createTestingModule({
			controllers: fixture.controllers,
			imports: [
				TypeOrmModule.forRoot(typeOrmOptions()),
				TypeOrmModule.forFeature(fixture.entities),
				ApiAuthorizationModule.forRoot({
					iam: {
						attachmentSources: [{ getAttachments: async () => await Promise.resolve({ attachments: [{ policyId: "ledger-policy", principalId: PRINCIPAL.id, principalType: EApiAuthorizationPrincipalType.USER }], boundaries: [] }) }],
						documentSources: [
							{
								getDocumentsByIds: async (ids: ReadonlyArray<string>): Promise<ReadonlyArray<IApiPolicyDocumentRecord>> =>
									await Promise.resolve(ids.includes("ledger-policy") ? [{ document: { Statement: [{ Action: ["ledger:entry:*"], Condition: { StringEquals: { "resource.ledger.amount": "10" } }, Effect: EApiPolicyEffect.ALLOW, Resource: ["ledger:entry/*"] }], Version: "2012-10-17" }, id: "ledger-policy", namespace: "ledger:entry", sourceType: EApiPolicySourceType.DATABASE, version: "1" }] : []),
							},
						],
					},
					principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user as never) },
				} as never),
				ApiSubscriberModule,
			],
			providers: fixture.providers,
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		await app.init();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
		fastify = app.getHttpAdapter().getInstance();

		const dataSource: DataSource = app.get<DataSource>(getDataSourceToken());
		const [accountEntity, ledgerEntity] = fixture.entities as [Type<unknown>, Type<unknown>];

		await dataSource.getRepository(accountEntity).save({ id: ACCOUNT_ID, name: "account" });
		await dataSource.getRepository(ledgerEntity).save([
			{ amount: "10", createdAt: new Date(LEDGER_ONE.createdAt), id: LEDGER_ONE.id },
			{ amount: "20", createdAt: new Date(LEDGER_TWO.createdAt), id: LEDGER_TWO.id },
		]);
		await dataSource.getRepository(fixture.entry).save([
			{
				account: { id: ACCOUNT_ID },
				eagerLedger: { createdAt: new Date(LEDGER_TWO.createdAt), id: LEDGER_TWO.id },
				id: FULL_ENTRY,
				ledger: { createdAt: new Date(LEDGER_ONE.createdAt), id: LEDGER_ONE.id },
				ledgers: [
					{ createdAt: new Date(LEDGER_ONE.createdAt), id: LEDGER_ONE.id },
					{ createdAt: new Date(LEDGER_TWO.createdAt), id: LEDGER_TWO.id },
				],
				name: "full",
			},
			{ account: null, eagerLedger: null, id: EMPTY_ENTRY, ledger: null, ledgers: [], name: "empty" },
		]);
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	it("sends every primary key column of the ledger, and { id } of the account, on GET through join columns, a join, and the eager path", async () => {
		const full: Record<string, unknown> = await read(`/composite-entries/${FULL_ENTRY}`);

		expect(full).toEqual({ account: { id: ACCOUNT_ID }, eagerLedger: LEDGER_TWO, id: FULL_ENTRY, ledger: LEDGER_ONE, ledgers: expect.arrayContaining([LEDGER_ONE, LEDGER_TWO]) as unknown, name: "full" });
		expect(full.ledgers).toHaveLength(2);
		expect(await read(`/composite-entries-joined/${FULL_ENTRY}`)).toEqual({ account: { id: ACCOUNT_ID }, eagerLedger: LEDGER_TWO, id: FULL_ENTRY, ledger: LEDGER_ONE, name: "full" });
	});

	it("sends null for a null to-one reference, not an object of nulls, and [] for no rows", async () => {
		expect(await read(`/composite-entries/${EMPTY_ENTRY}`)).toEqual({ account: null, eagerLedger: null, id: EMPTY_ENTRY, ledger: null, ledgers: [], name: "empty" });
		expect(await read(`/composite-entries-joined/${EMPTY_ENTRY}`)).toEqual({ account: null, eagerLedger: null, id: EMPTY_ENTRY, ledger: null, name: "empty" });
	});

	it("sends the same references on GET_LIST", async () => {
		const list: { items: Array<Record<string, unknown>> } = (await read("/composite-entries?limit=10&page=1")) as never;

		expect(list.items.map((item: Record<string, unknown>): unknown => [item.id, item.account, item.ledger, item.eagerLedger])).toEqual([
			[FULL_ENTRY, { id: ACCOUNT_ID }, LEDGER_ONE, LEDGER_TWO],
			[EMPTY_ENTRY, null, null, null],
		]);
	});

	it("describes in OpenAPI exactly the keys the wire carries, each required, on GET and GET_LIST", () => {
		const ledgerShape = { keys: ["createdAt", "id"], required: ["createdAt", "id"], types: { createdAt: "string:date-time", id: "string:uuid" } };

		for (const path of ["/composite-entries/{id}", "/composite-entries", "/composite-entries-joined/{id}"]) {
			expect(referenceShape(relationSchema(path, "ledger"))).toEqual(ledgerShape);
			expect(referenceShape(relationSchema(path, "eagerLedger"))).toEqual(ledgerShape);
			expect(relationSchema(path, "ledger")).toMatchObject({ nullable: true, required: true });
			expect(relationSchema(path, "eagerLedger")).toMatchObject({ nullable: true, required: true });
		}

		expect(relationSchema("/composite-entries/{id}", "ledgers")).toMatchObject({ minItems: 0, required: true, type: "array" });
		expect(referenceShape(relationSchema("/composite-entries/{id}", "ledgers").items as TSchema)).toEqual(ledgerShape);
	});

	it("keeps the house { id } reference of a target keyed by id alone in OpenAPI and on the wire", () => {
		for (const path of ["/composite-entries/{id}", "/composite-entries", "/composite-entries-joined/{id}"]) {
			expect(referenceShape(relationSchema(path, "account"))).toEqual({ keys: ["id"], required: ["id"], types: { id: "string:uuid" } });
			expect(relationSchema(path, "account")).toMatchObject({ nullable: true, required: true });
		}
	});

	it("reads the house { id } reference of the account from the join column of the entry, and joins it for an object include, as before", async () => {
		const accounts: string = `e2e_composite_reference_accounts_${isPostgres ? "pg" : "sqlite"}`;
		const fromColumn: Array<string> = await selects(`/composite-entries/${FULL_ENTRY}`);
		const joined: Array<string> = await selects(`/composite-entries-joined/${FULL_ENTRY}`);

		expect(fromColumn.length).toBeGreaterThan(0);
		expect(fromColumn.some((statement: string): boolean => statement.includes(accounts))).toBe(false);
		expect(joined.some((statement: string): boolean => statement.includes(accounts))).toBe(true);
	});

	it("filters a list by a key of the published reference and keeps a required filter over it", async () => {
		const byKey: { items: Array<{ id: string }> } = (await read(`/composite-entries?limit=10&page=1&ledger.id[operator]=eq&ledger.id[value]=${LEDGER_ONE.id}`)) as never;
		const missing = await fastify.inject({ method: "GET", url: "/composite-entries-required?limit=10&page=1" });
		const required: { items: Array<Record<string, unknown>> } = (await read("/composite-entries-required?limit=10&page=1&ledger.amount[operator]=eq&ledger.amount[value]=10")) as never;

		expect(byKey.items.map(({ id }: { id: string }): string => id)).toEqual([FULL_ENTRY]);
		expect(missing.statusCode).toBe(HttpStatus.BAD_REQUEST);
		expect(required.items.map((item: Record<string, unknown>): unknown => [item.id, item.ledger])).toEqual([[FULL_ENTRY, LEDGER_ONE]]);
	});

	it("keeps IAM scopes over a column of the related ledger", async () => {
		const list: { items: Array<Record<string, unknown>> } = (await read("/composite-entries-scoped?limit=10&page=1")) as never;
		const outside = await fastify.inject({ method: "GET", url: `/composite-entries-scoped/${EMPTY_ENTRY}` });

		expect(list.items.map((item: Record<string, unknown>): unknown => [item.id, item.ledger])).toEqual([[FULL_ENTRY, LEDGER_ONE]]);
		expect(await read(`/composite-entries-scoped/${FULL_ENTRY}`)).toMatchObject({ ledger: LEDGER_ONE });
		expect(outside.statusCode).toBe(HttpStatus.NOT_FOUND);
	});

	it("refuses at startup SCALAR on the ledger, saying to use OBJECT or a unique key", () => {
		expect(() => fixture.createRefused(`CompositeRefusedScalar${isPostgres ? "Pg" : "Lite"}`, { shape: EApiControllerRelationReferenceShape.SCALAR })).toThrow(
			/Response relation CompositeReferenceEntryEntity\.ledger in the get response DTO of controller prefix "CompositeRefusedScalar(Pg|Lite)" cannot be sent as a SCALAR reference, because the primary key of CompositeReferenceLedgerEntity has 2 columns \(id, createdAt\) and a reference is the primary key\. Set relations\.response\.reference\.shape to OBJECT, which sends every primary key column, or set relations\.response\.reference\.key to a unique column of CompositeReferenceLedgerEntity/,
		);
	});

	it("refuses at startup a reference key that is not unique on the ledger, saying to drop it or name a unique column", () => {
		expect(() => fixture.createRefused(`CompositeRefusedKey${isPostgres ? "Pg" : "Lite"}`, { key: "createdAt", shape: EApiControllerRelationReferenceShape.OBJECT })).toThrow(
			/Response relation reference key "createdAt" of CompositeReferenceEntryEntity\.ledger in the get response DTO of controller prefix "CompositeRefusedKey(Pg|Lite)" does not identify a row of CompositeReferenceLedgerEntity: it is not the single-column primary key of CompositeReferenceLedgerEntity and has no single-column unique constraint or index\. Remove relations\.response\.reference\.key/,
		);
	});
});
