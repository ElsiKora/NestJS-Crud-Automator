import "reflect-metadata";

import type { INestApplication, Type } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { DataSource, Repository } from "typeorm";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { ChildEntity, Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation, TableInheritance } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiControllerGetListQueryUnlistedFields, EApiControllerRelationReferenceShape, EApiControllerRequestTarget, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType, EFilterOrderDirection } from "../../src/index";

const LEDGER: { id: string; region: string } = { id: "d1000000-0000-4000-8000-000000000001", region: "eu" };
const SITE: { code: string; id: string } = { code: "north", id: "d2000000-0000-4000-8000-000000000001" };
const CARD_ID: string = "e1000000-0000-4000-8000-000000000001";
const EMPTY_CARD_ID: string = "e1000000-0000-4000-8000-000000000002";
const NOTE_ID: string = "e1000000-0000-4000-8000-000000000003";

const DISABLED = { generation: { isEnabled: false } } as const;
const TEXT_DESCRIBE = { description: "text", exampleValue: "text", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[a-z]+$/", type: EApiPropertyDescribeType.STRING } as const;

interface IFixture {
	controllers: Array<Type<unknown>>;
	entities: Array<Type<unknown>>;
	providers: Array<Type<unknown>>;
}

type TSchema = Record<string, unknown>;

/**
 * Builds the entities and controllers of one database.
 * A single table inheritance root has two child entities, and each declares a relation the root does not:
 * a card points at a ledger keyed by (id, region), a note at a site keyed by its code alone, which also has a unique id column.
 * @param {string} suffix - Table name suffix of the database.
 * @returns {IFixture} Fixture classes.
 */
function createFixture(suffix: string): IFixture {
	@Entity(`e2e_child_reference_ledgers_${suffix}`)
	class ChildReferenceLedgerEntity {
		@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
		@PrimaryColumn({ type: "uuid" })
		public id!: string;

		@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "region" })
		@PrimaryColumn({ type: "varchar" })
		public region!: string;
	}

	@Entity(`e2e_child_reference_sites_${suffix}`)
	class ChildReferenceSiteEntity {
		@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "code" })
		@PrimaryColumn({ type: "varchar" })
		public code!: string;

		@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
		@Column({ type: "uuid", unique: true })
		public id!: string;
	}

	@Entity(`e2e_child_reference_items_${suffix}`)
	@TableInheritance({ column: { name: "kind", type: "varchar" } })
	class ChildReferenceItemEntity {
		@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
		@PrimaryColumn({ type: "uuid" })
		public id!: string;

		@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "kind" })
		@Column({ type: "varchar" })
		public kind!: string;
	}

	@ChildEntity("card")
	class ChildReferenceCardEntity extends ChildReferenceItemEntity {
		@ApiPropertyDescribe({ description: "ledger", type: EApiPropertyDescribeType.RELATION })
		@ManyToOne(() => ChildReferenceLedgerEntity, { nullable: true })
		@JoinColumn([
			{ name: "ledgerId", referencedColumnName: "id" },
			{ name: "ledgerRegion", referencedColumnName: "region" },
		])
		public ledger?: null | Relation<ChildReferenceLedgerEntity>;
	}

	@ChildEntity("note")
	class ChildReferenceNoteEntity extends ChildReferenceItemEntity {
		@ApiPropertyDescribe({ description: "site", type: EApiPropertyDescribeType.RELATION })
		@ManyToOne(() => ChildReferenceSiteEntity, { nullable: true })
		@JoinColumn({ name: "siteCode", referencedColumnName: "code" })
		public site?: null | Relation<ChildReferenceSiteEntity>;
	}

	@Injectable()
	@ApiService({ entity: ChildReferenceItemEntity })
	class ChildReferenceItemService extends ApiServiceBase<ChildReferenceItemEntity> {
		@InjectRepository(ChildReferenceItemEntity)
		public readonly repository!: Repository<ChildReferenceItemEntity>;
	}

	const createController = (name: string, path: string, relations: Record<string, unknown>): Type<unknown> => {
		const controller: Type<{ service: ChildReferenceItemService }> = {
			[`${name}Controller`]: class {
				public readonly service!: ChildReferenceItemService;
			},
		}[`${name}Controller`] as Type<{ service: ChildReferenceItemService }>;

		Inject(ChildReferenceItemService)(controller.prototype as object, "service");

		return ApiController<ChildReferenceItemEntity>({
			entity: ChildReferenceItemEntity,
			name,
			path,
			routes: {
				[EApiRouteType.CREATE]: DISABLED,
				[EApiRouteType.DELETE]: DISABLED,
				[EApiRouteType.GET]: { relations },
				[EApiRouteType.GET_LIST]: {
					relations,
					request: {
						[EApiControllerRequestTarget.QUERY]: {
							filter: { fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
							order: { fields: {}, tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: "id" }], unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						},
					},
				},
				[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
				[EApiRouteType.UPDATE]: DISABLED,
			},
		} as never)(controller) as Type<unknown>;
	};

	return {
		controllers: [createController("ChildReferenceItems", "child-reference-items", { response: { load: { include: { ledger: true, site: true } }, reference: { shape: EApiControllerRelationReferenceShape.OBJECT } } }), createController("ChildReferenceSites", "child-reference-sites", { response: { load: { include: { site: true } }, reference: { key: "id", shape: EApiControllerRelationReferenceShape.SCALAR } } })],
		entities: [ChildReferenceLedgerEntity, ChildReferenceSiteEntity, ChildReferenceItemEntity, ChildReferenceCardEntity, ChildReferenceNoteEntity],
		providers: [ChildReferenceItemService],
	};
}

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
])("references of relations declared only on a child entity on $databaseName (E2E)", ({ isPostgres }: { databaseName: string; isPostgres: boolean }) => {
	const fixture: IFixture = createFixture(isPostgres ? "pg" : "sqlite");
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer | undefined;
	let document: OpenAPIObject;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ body: string; json: () => unknown; statusCode: number }> };

	const typeOrmOptions = (): TypeOrmModuleOptions => (container ? { dropSchema: true, entities: fixture.entities, synchronize: true, type: "postgres", url: container.getConnectionUri() } : { database: ":memory:", dropSchema: true, entities: fixture.entities, synchronize: true, type: "better-sqlite3" });

	const read = async (url: string): Promise<Record<string, unknown>> => {
		const response = await fastify.inject({ method: "GET", url });

		expect(response.statusCode, response.body).toBe(HttpStatus.OK);

		return response.json() as Record<string, unknown>;
	};

	/**
	 * Collects the schemas of a relation property in every generated response DTO of a controller that declares it.
	 * @param {string} prefix - Start of the DTO names of the controller.
	 * @param {string} name - Relation property.
	 * @returns {Array<TSchema>} Property schemas, one per DTO.
	 */
	const relationSchemas = (prefix: string, name: string): Array<TSchema> =>
		Object.entries(document.components?.schemas ?? {})
			.filter(([schemaName, schema]: [string, unknown]): boolean => schemaName.startsWith(prefix) && Boolean((schema as TSchema).properties && ((schema as TSchema).properties as Record<string, unknown>)[name]))
			.map(([, schema]: [string, unknown]): TSchema => ((schema as TSchema).properties as Record<string, TSchema>)[name]!);

	/**
	 * Describes a reference schema by its keys and the keys it requires.
	 * @param {TSchema} schema - Property schema of a reference.
	 * @returns {{ keys: Array<string>; required: Array<string> }} Keys and required keys.
	 */
	const referenceShape = (schema: TSchema): { keys: Array<string>; required: Array<string> } => {
		const object: TSchema = resolve(document, schema);

		return { keys: Object.keys((object.properties as Record<string, TSchema> | undefined) ?? {}).toSorted(), required: ((object.required as Array<string> | undefined) ?? []).toSorted() };
	};

	beforeAll(async () => {
		if (isPostgres) {
			container = await new PostgreSqlContainer("postgres:17-alpine").start();
		}

		const moduleReference = await Test.createTestingModule({
			controllers: fixture.controllers,
			imports: [TypeOrmModule.forRoot(typeOrmOptions()), TypeOrmModule.forFeature(fixture.entities), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: fixture.providers,
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		await app.init();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
		fastify = app.getHttpAdapter().getInstance();

		const dataSource: DataSource = app.get<DataSource>(getDataSourceToken());
		const [ledgerEntity, siteEntity, , cardEntity, noteEntity] = fixture.entities as [Type<unknown>, Type<unknown>, Type<unknown>, Type<unknown>, Type<unknown>];

		await dataSource.getRepository(ledgerEntity).save(LEDGER);
		await dataSource.getRepository(siteEntity).save(SITE);
		await dataSource.getRepository(cardEntity).save([
			{ id: CARD_ID, ledger: LEDGER },
			{ id: EMPTY_CARD_ID, ledger: null },
		]);
		await dataSource.getRepository(noteEntity).save({ id: NOTE_ID, site: { code: SITE.code } });
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();
	});

	it("sends the primary key of the target of the row's own child entity on GET", async () => {
		expect(await read(`/child-reference-items/${CARD_ID}`)).toEqual({ id: CARD_ID, kind: "card", ledger: LEDGER });
		expect(await read(`/child-reference-items/${EMPTY_CARD_ID}`)).toEqual({ id: EMPTY_CARD_ID, kind: "card", ledger: null });
		expect(await read(`/child-reference-items/${NOTE_ID}`)).toEqual({ id: NOTE_ID, kind: "note", site: { code: SITE.code } });
	});

	it("sends each row's own reference in one GET_LIST of mixed child entities", async () => {
		const list: { items: Array<Record<string, unknown>> } = (await read("/child-reference-items?limit=10&page=1")) as never;

		expect(list.items).toEqual([
			{ id: CARD_ID, kind: "card", ledger: LEDGER },
			{ id: EMPTY_CARD_ID, kind: "card", ledger: null },
			{ id: NOTE_ID, kind: "note", site: { code: SITE.code } },
		]);
	});

	it("describes in each child DTO exactly the keys the wire carries, each required", () => {
		const ledgerSchemas: Array<TSchema> = relationSchemas("ChildReferenceItems", "ledger");
		const siteSchemas: Array<TSchema> = relationSchemas("ChildReferenceItems", "site");

		expect(ledgerSchemas.length).toBeGreaterThanOrEqual(2);
		expect(siteSchemas.length).toBeGreaterThanOrEqual(2);

		for (const schema of ledgerSchemas) {
			expect(referenceShape(schema)).toEqual({ keys: ["id", "region"], required: ["id", "region"] });
		}

		for (const schema of siteSchemas) {
			expect(referenceShape(schema)).toEqual({ keys: ["code"], required: ["code"] });
		}
	});

	it("sends and describes a SCALAR reference with the key id as the code of a site keyed by its code", async () => {
		expect(await read(`/child-reference-sites/${NOTE_ID}`)).toEqual({ id: NOTE_ID, kind: "note", site: SITE.code });

		const siteSchemas: Array<TSchema> = relationSchemas("ChildReferenceSites", "site");

		expect(siteSchemas.length).toBeGreaterThanOrEqual(2);

		for (const schema of siteSchemas) {
			expect(resolve(document, schema)).toMatchObject({ type: "string" });
		}
	});
});
