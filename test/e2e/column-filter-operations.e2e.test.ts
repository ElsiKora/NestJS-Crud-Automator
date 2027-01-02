import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { ColumnOptions, ColumnType } from "typeorm";

import { Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryColumn, Repository, VirtualColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType, EFilterOperation } from "../../src/index";

enum EColumnFilterLevel {
	HIGH = "high",
	LOW = "low",
}

// Lists the database holds as one text.
const TEXT_LISTS: ReadonlySet<string> = new Set<string>(["codes", "notes"]);
const REFERENCE: string = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LIST = { isArray: true, isUniqueItems: false, maxItems: 5, minItems: 0 } as const;
const describeInteger = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 1000, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER });
const describeText = (description: string, options: object = {}): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "10", format: EApiPropertyStringType.STRING, maxLength: 40, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING, ...options } as never);
const describeTextList = (description: string): PropertyDecorator => describeText(description, { ...LIST, exampleValue: ["10"] });
const describeBigInt = (description: string): PropertyDecorator => describeText(description, { format: EApiPropertyStringType.BIGINT_STRING, maxLength: 20, pattern: "/^(0|-?[1-9][0-9]{0,18})$/" });

@Entity("column_filter_owners")
class ColumnFilterOwnerEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@Column({ type: "bigint" })
	@describeBigInt("balance")
	public balance!: string;

	@Column({ array: true, type: "text" })
	@describeTextList("marks")
	public marks!: Array<string>;

	@Column({ type: "varchar" })
	@describeText("name")
	public name!: string;
}

@Entity("column_filter_countries")
class ColumnFilterCountryEntity {
	@describeText("code")
	@PrimaryColumn({ type: "varchar" })
	public code!: string;
}

@Entity("column_filter_rows")
class ColumnFilterRowEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@Column({ nullable: true, type: "bigint" })
	@describeBigInt("amount")
	public amount!: null | string;

	@Column({ array: true, nullable: true, type: "bigint" })
	@describeText("amounts", { ...LIST, exampleValue: ["10"], format: EApiPropertyStringType.BIGINT_STRING, maxLength: 20, pattern: "/^(0|-?[1-9][0-9]{0,18})$/" })
	public amounts!: Array<string> | null;

	@describeText("alias")
	@VirtualColumn({ query: (alias: string): string => `SELECT ${alias}."label"` })
	public alias!: null | string;

	@Column({ nullable: true, type: "simple-array" })
	@describeTextList("codes")
	public codes!: Array<string> | null;

	@Column({ type: "int" })
	@describeInteger("count")
	public count!: number;

	@JoinColumn({ name: "country" })
	@ManyToOne(() => ColumnFilterCountryEntity)
	@describeText("country")
	public country!: ColumnFilterCountryEntity | string;

	@CreateDateColumn()
	@describeText("createdAt")
	public createdAt!: Date;

	@ApiPropertyDescribe({ description: "day", format: EApiPropertyDateType.DATE, identifier: EApiPropertyDateIdentifier.DATE, type: EApiPropertyDescribeType.DATE } as never)
	@Column({ type: "date" })
	public day!: string;

	@Column({ nullable: true, type: "json" })
	@describeText("document")
	public document!: null | string;

	@Column({ type: "boolean" })
	@ApiPropertyDescribe({ description: "isActive", type: EApiPropertyDescribeType.BOOLEAN })
	public isActive!: boolean;

	@Column({ type: "varchar" })
	@describeText("label")
	public label!: string;

	@ApiPropertyDescribe({ description: "level", enum: EColumnFilterLevel, enumName: "EColumnFilterLevel", type: EApiPropertyDescribeType.ENUM })
	@Column({ enum: EColumnFilterLevel, type: "enum" })
	public level!: EColumnFilterLevel;

	@ApiPropertyDescribe({ ...LIST, description: "levels", enum: EColumnFilterLevel, enumName: "EColumnFilterLevel", type: EApiPropertyDescribeType.ENUM } as never)
	@Column({ array: true, enum: EColumnFilterLevel, nullable: true, type: "enum" })
	public levels!: Array<EColumnFilterLevel> | null;

	@Column({ nullable: true, type: "simple-json" })
	@describeTextList("notes")
	public notes!: Array<string> | null;

	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => ColumnFilterOwnerEntity)
	@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
	public owner!: ColumnFilterOwnerEntity;

	@Column({ precision: 20, scale: 2, type: "decimal" })
	@describeText("price")
	public price!: string;

	@Column({ type: "uuid" })
	@describeText("reference", { exampleValue: REFERENCE, format: EApiPropertyStringType.UUID, maxLength: 36, minLength: 36 })
	public reference!: string;

	@Column({ array: true, type: "text" })
	@describeTextList("tags")
	public tags!: Array<string>;
}

@ApiService({ entity: ColumnFilterRowEntity })
@Injectable()
class ColumnFilterRowService extends ApiServiceBase<ColumnFilterRowEntity> {
	@InjectRepository(ColumnFilterRowEntity)
	public readonly repository!: Repository<ColumnFilterRowEntity>;
}

const off = { generation: { isEnabled: false } } as const;
const routesOf = (getList: object): never => ({ [EApiRouteType.CREATE]: off, [EApiRouteType.DELETE]: off, [EApiRouteType.GET]: off, [EApiRouteType.GET_LIST]: getList, [EApiRouteType.PARTIAL_UPDATE]: off, [EApiRouteType.UPDATE]: off }) as never;
const queryOf = (query: object): object => ({ request: { [EApiControllerRequestTarget.QUERY]: query } });
const INHERITED = { filter: { fields: { id: { allowedOperations: [EFilterOperation.EQ], isEnabled: true } }, unlistedFields: EApiControllerGetListQueryUnlistedFields.INHERIT } } as const;

@ApiController<ColumnFilterRowEntity>({ entity: ColumnFilterRowEntity, name: "ColumnFilterUntyped", path: "column-filter/untyped", routes: routesOf({}) })
class ColumnFilterUntypedController {
	@Inject(ColumnFilterRowService)
	public readonly service!: ColumnFilterRowService;
}

@ApiController<ColumnFilterRowEntity>({ entity: ColumnFilterRowEntity, name: "ColumnFilterInherited", path: "column-filter/inherited", routes: routesOf(queryOf(INHERITED)) })
class ColumnFilterInheritedController {
	@Inject(ColumnFilterRowService)
	public readonly service!: ColumnFilterRowService;
}

const NULLS: ReadonlyArray<EFilterOperation> = [EFilterOperation.ISNULL, EFilterOperation.NOTNULL];
const MEMBERSHIP: ReadonlyArray<EFilterOperation> = [EFilterOperation.EQ, EFilterOperation.IN, EFilterOperation.NE, EFilterOperation.NOTIN];
const RANGE: ReadonlyArray<EFilterOperation> = [EFilterOperation.BETWEEN, EFilterOperation.GT, EFilterOperation.GTE, EFilterOperation.LT, EFilterOperation.LTE];
const SEARCHES: ReadonlyArray<EFilterOperation> = [EFilterOperation.CONT, EFilterOperation.CONTL, EFilterOperation.ENDS, EFilterOperation.ENDSL, EFilterOperation.EQL, EFilterOperation.INL, EFilterOperation.NEL, EFilterOperation.NOTINL, EFilterOperation.STARTS, EFilterOperation.STARTSL];
const LISTS: ReadonlySet<EFilterOperation> = new Set<EFilterOperation>([EFilterOperation.EXCL, EFilterOperation.EXCLL, EFilterOperation.IN, EFilterOperation.INL, EFilterOperation.NOTIN, EFilterOperation.NOTINL]);

// What each column offers besides `isnull` and `notnull`, with a value its schema accepts.
const FIELDS: ReadonlyArray<{ field: string; isNullable: boolean; operations: ReadonlyArray<EFilterOperation>; value: string }> = [
	{ field: "amount", isNullable: true, operations: MEMBERSHIP, value: "10" },
	{ field: "alias", isNullable: false, operations: [...MEMBERSHIP, ...SEARCHES], value: "x10" },
	{ field: "amounts", isNullable: true, operations: [], value: "10" },
	{ field: "codes", isNullable: true, operations: [...MEMBERSHIP, ...SEARCHES], value: "10" },
	{ field: "count", isNullable: false, operations: [...MEMBERSHIP, ...RANGE], value: "10" },
	{ field: "country", isNullable: false, operations: [...MEMBERSHIP, ...SEARCHES], value: "RU" },
	{ field: "createdAt", isNullable: false, operations: MEMBERSHIP, value: "2027-01-02" },
	{ field: "day", isNullable: false, operations: [EFilterOperation.EQ, EFilterOperation.NE, ...RANGE], value: "2027-01-02" },
	{ field: "document", isNullable: true, operations: [], value: "10" },
	{ field: "isActive", isNullable: false, operations: MEMBERSHIP, value: "true" },
	{ field: "label", isNullable: false, operations: [...MEMBERSHIP, ...SEARCHES], value: "10" },
	{ field: "level", isNullable: false, operations: MEMBERSHIP, value: "low" },
	{ field: "levels", isNullable: true, operations: [], value: "low" },
	{ field: "notes", isNullable: true, operations: [...MEMBERSHIP, ...SEARCHES], value: "10" },
	{ field: "owner.balance", isNullable: false, operations: MEMBERSHIP, value: "10" },
	{ field: "owner.marks", isNullable: false, operations: [], value: "10" },
	{ field: "owner.name", isNullable: false, operations: [...MEMBERSHIP, ...SEARCHES], value: "10" },
	{ field: "price", isNullable: false, operations: MEMBERSHIP, value: "10" },
	{ field: "reference", isNullable: false, operations: MEMBERSHIP, value: REFERENCE },
	{ field: "tags", isNullable: false, operations: [], value: "10" },
];

/**
 * Writes the query of one filter group with the operand its operation takes.
 * @param {string} field - Filter field.
 * @param {EFilterOperation} operation - Filter operation.
 * @param {string} value - Value the field accepts.
 * @returns {string} The query.
 */
function queryFor(field: string, operation: EFilterOperation, value: string): string {
	const operator: string = `${field}[operator]=${operation}`;

	if (NULLS.includes(operation)) {
		return operator;
	}

	if (operation === EFilterOperation.BETWEEN) {
		return `${operator}&${field}[values]=${value}&${field}[values]=${value}`;
	}

	return `${operator}&${field}[${LISTS.has(operation) ? "values" : "value"}]=${value}`;
}

describe("GET_LIST filter operations by the column on PostgreSQL 17 (E2E)", () => {
	let app: INestApplication | undefined;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
	let postgres: StartedPostgreSqlContainer | undefined;

	const statusOf = async (path: string, query: string): Promise<number> => (await fastify.inject({ method: "GET", url: `/column-filter/${path}?limit=10&page=1&${query}` })).statusCode;
	const idsOf = async (path: string, query: string): Promise<Array<number>> => ((await fastify.inject({ method: "GET", url: `/column-filter/${path}?limit=10&page=1&${query}` })).json() as { items: Array<{ id: number }> }).items.map(({ id }: { id: number }): number => id).sort((left: number, right: number): number => left - right);

	beforeAll(async () => {
		const entities: Array<new () => unknown> = [ColumnFilterCountryEntity, ColumnFilterOwnerEntity, ColumnFilterRowEntity];

		postgres = await new PostgreSqlContainer("postgres:17-alpine").start();

		const moduleReference = await Test.createTestingModule({
			controllers: [ColumnFilterInheritedController, ColumnFilterUntypedController],
			imports: [TypeOrmModule.forRoot({ dropSchema: true, entities, synchronize: true, type: "postgres", url: postgres.getConnectionUri() }), TypeOrmModule.forFeature(entities), ApiAuthorizationModule, ApiSubscriberModule],
			providers: [ColumnFilterRowService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		await app.init();
		fastify = app.getHttpAdapter().getInstance();

		const { repository }: ColumnFilterRowService = app.get(ColumnFilterRowService);
		const row = { count: 10, country: "RU", day: "2027-01-02", isActive: true, level: EColumnFilterLevel.LOW, owner: { id: 1 }, price: "10", reference: REFERENCE, tags: ["a"] };

		await repository.manager.insert(ColumnFilterCountryEntity, { code: "RU" });
		await repository.manager.insert(ColumnFilterOwnerEntity, { balance: "10", id: 1, marks: ["a"], name: "x10" });
		await repository.insert([
			{ ...row, amount: "10", amounts: ["10"], codes: ["10", "20"], document: "10", id: 1, label: "x10", levels: [EColumnFilterLevel.LOW], notes: ["10"] },
			{ ...row, amount: null, amounts: null, codes: null, document: null, id: 2, label: "other", levels: null, notes: null },
		]);
	}, 240_000);

	afterAll(async () => {
		await app?.close();
		await postgres?.stop();
	});

	describe.each(["untyped", "inherited"])("%s list", (path: string) => {
		it.each(FIELDS)("answers every operation $field offers and refuses every other with 400", async ({ field, isNullable, operations, value }: (typeof FIELDS)[number]) => {
			// A list without a typed filter offers the two checks for null on every column.
			const offered: Array<EFilterOperation> = [...operations, ...(path === "untyped" || isNullable ? NULLS : [])];
			// A property described as a list takes its operand in `[values]` only, so an operation of one value answers 400 whatever the column.
			const answered: Array<EFilterOperation> = offered.filter((operation: EFilterOperation): boolean => !TEXT_LISTS.has(field) || LISTS.has(operation) || NULLS.includes(operation));
			const statuses: Array<[EFilterOperation, number]> = [];

			for (const operation of Object.values(EFilterOperation)) {
				statuses.push([operation, await statusOf(path, queryFor(field, operation, value))]);
			}

			expect(statuses.filter(([, status]: [EFilterOperation, number]): boolean => status !== 200 && status !== 400)).toEqual([]);
			expect(
				statuses
					.filter(([, status]: [EFilterOperation, number]): boolean => status === 200)
					.map(([operation]: [EFilterOperation, number]): EFilterOperation => operation)
					.toSorted(),
			).toEqual(answered.toSorted());
		});

		it("still finds the rows", async () => {
			await expect(idsOf(path, "amount[operator]=eq&amount[value]=10")).resolves.toEqual([1]);
			await expect(idsOf(path, "label[operator]=cont&label[value]=10")).resolves.toEqual([1]);
			await expect(idsOf(path, "codes[operator]=notnull")).resolves.toEqual([1]);
			await expect(idsOf(path, "alias[operator]=cont&alias[value]=10")).resolves.toEqual([1]);
			await expect(idsOf(path, "country[operator]=eql&country[value]=ru")).resolves.toEqual([1, 2]);
			await expect(idsOf(path, "amounts[operator]=isnull")).resolves.toEqual([2]);
			await expect(idsOf(path, "levels[operator]=notnull")).resolves.toEqual([1]);
			await expect(idsOf(path, "owner.name[operator]=starts&owner.name[value]=x")).resolves.toEqual([1, 2]);
		});
	});

	it("publishes what each column answers", () => {
		const document: OpenAPIObject = SwaggerModule.createDocument(app as INestApplication, new DocumentBuilder().build());
		const inherited = document.paths["/column-filter/inherited"]?.get?.parameters as unknown as Array<{ name: string; schema: { oneOf?: Array<{ properties: { operator: { enum: Array<string> } } }> } }>;
		const untyped = document.paths["/column-filter/untyped"]?.get?.parameters as unknown as Array<{ name: string; schema: { $ref?: string; enum?: Array<string> } }>;
		const schemas = document.components?.schemas as Record<string, { enum?: Array<string> }>;
		const publishedBy = (name: string): Array<string> | undefined => {
			const schema: undefined | { $ref?: string; enum?: Array<string> } = untyped.find((parameter: { name: string }): boolean => parameter.name === `${name}[operator]`)?.schema;

			return schema?.$ref ? schemas[schema.$ref.split("/").at(-1) ?? ""]?.enum : schema?.enum;
		};

		for (const { field, isNullable, operations } of FIELDS) {
			const branches = inherited.find((parameter: { name: string }): boolean => parameter.name === field)?.schema.oneOf;

			expect([field, publishedBy(field)?.toSorted()]).toEqual([field, [...operations, ...NULLS].toSorted()]);
			expect([field, branches?.flatMap(({ properties }: { properties: { operator: { enum: Array<string> } } }): Array<string> => properties.operator.enum).toSorted()]).toEqual([field, operations.length === 0 && !isNullable ? undefined : [...operations, ...(isNullable ? NULLS : [])].toSorted()]);
		}
	});
});

describe("GET_LIST filter operations a column cannot answer at startup (E2E)", () => {
	/**
	 * Declares a list that names one operation for a column by hand.
	 * @param {ColumnOptions} options - TypeORM options of the column.
	 * @param {EFilterOperation} operation - Operation the list allows.
	 * @returns {() => void} The declaration.
	 */
	function declare(options: ColumnOptions, operation: EFilterOperation): () => void {
		@Entity(`column_filter_refused_${String(options.type)}_${String(options.array === true)}_${operation}`.replaceAll(" ", "_"))
		class RefusedEntity {
			@describeInteger("id")
			@PrimaryColumn({ type: "int" })
			public id!: number;

			@Column(options)
			@describeText("amount", options.array === true ? { ...LIST, exampleValue: ["10"] } : {})
			public amount!: string;
		}

		class RefusedController {
			public service!: never;
		}

		return (): void => {
			ApiController<RefusedEntity>({ entity: RefusedEntity, name: `ColumnFilterRefused${String(options.type)}${operation}`, path: "column-filter/refused", routes: routesOf(queryOf({ filter: { fields: { amount: { allowedOperations: [operation], isEnabled: true } }, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT } })) })(RefusedController);
		};
	}

	it.each<ColumnType>(["bigint", "BigInt" as ColumnType, "decimal", "numeric", "int", "uuid", "timestamptz", "jsonb", "inet", "enum", Number])("refuses a text search over %s and names the reason", (type: ColumnType) => {
		for (const operation of SEARCHES) {
			expect(declare({ type }, operation)).toThrow(`GET_LIST filter operation "${operation}" is incompatible with field "amount": a text search needs a text column, and its column type is "${typeof type === "function" ? type.name : String(type).toLowerCase()}"`);
		}

		expect(declare({ type }, EFilterOperation.EQ)).not.toThrow();
	});

	it("refuses every comparison with a json column", () => {
		for (const operation of [...MEMBERSHIP, ...SEARCHES]) {
			expect(declare({ type: "json" }, operation)).toThrow(`GET_LIST filter operation "${operation}" is incompatible with field "amount": its column type is "json", which only takes isnull and notnull`);
		}
	});

	it.each<ColumnType>(["text", "varchar", "character varying", "citext", "simple-array", "simple-json", String])("takes a text search over %s", (type: ColumnType) => {
		for (const operation of SEARCHES) {
			expect(declare({ type }, operation)).not.toThrow();
		}
	});

	it("refuses every comparison with an array column and takes the checks for null", () => {
		for (const operation of [...MEMBERSHIP, ...SEARCHES]) {
			expect(declare({ array: true, nullable: true, type: "text" }, operation)).toThrow(`GET_LIST filter operation "${operation}" is incompatible with field "amount": its column is an array, which only takes isnull and notnull`);
		}

		for (const operation of NULLS) {
			expect(declare({ array: true, nullable: true, type: "text" }, operation)).not.toThrow();
		}
	});
});
