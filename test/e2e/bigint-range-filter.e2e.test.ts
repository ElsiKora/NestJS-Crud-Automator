import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedMySqlContainer } from "@testcontainers/mysql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { ColumnType } from "typeorm";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { MySqlContainer } from "@testcontainers/mysql";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, Repository, VirtualColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiControllerGetListQueryFilterMissingBehavior, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType, EFilterOperation } from "../../src/index";

const describeInteger = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 1000, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER });
const describeBigInt = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "1000", format: EApiPropertyStringType.BIGINT_STRING, maxLength: 20, minLength: 1, pattern: "/^(0|-?[1-9][0-9]{0,18})$/", type: EApiPropertyDescribeType.STRING });
const describeHiddenRelation = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, isAutoDtoEnabled: false, type: EApiPropertyDescribeType.RELATION });

@Entity("bigint_range_accounts")
class BigIntRangeAccountEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@Column({ type: "bigint" })
	@describeBigInt("balance")
	public balance!: string;

	@describeHiddenRelation("entries")
	@OneToMany(() => BigIntRangeEntryEntity, (entry: BigIntRangeEntryEntity) => entry.account)
	public entries!: Array<BigIntRangeEntryEntity>;
}

@Entity("bigint_range_entries")
class BigIntRangeEntryEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@ApiPropertyDescribe({ description: "account", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "accountId" })
	@ManyToOne(() => BigIntRangeAccountEntity)
	public account!: BigIntRangeAccountEntity;

	@Column({ nullable: true, type: "bigint" })
	@describeBigInt("amount")
	public amount!: null | string;
}

@Injectable()
@ApiService({ entity: BigIntRangeAccountEntity })
class BigIntRangeAccountService extends ApiServiceBase<BigIntRangeAccountEntity> {
	@InjectRepository(BigIntRangeAccountEntity)
	public readonly repository!: Repository<BigIntRangeAccountEntity>;
}

@Injectable()
@ApiService({ entity: BigIntRangeEntryEntity })
class BigIntRangeEntryService extends ApiServiceBase<BigIntRangeEntryEntity> {
	@InjectRepository(BigIntRangeEntryEntity)
	public readonly repository!: Repository<BigIntRangeEntryEntity>;
}

const off = { generation: { isEnabled: false } } as const;
const routesOf = (getList: object): never => ({ [EApiRouteType.CREATE]: off, [EApiRouteType.DELETE]: off, [EApiRouteType.GET]: off, [EApiRouteType.GET_LIST]: getList, [EApiRouteType.PARTIAL_UPDATE]: off, [EApiRouteType.UPDATE]: off }) as never;
const typed = (fields: object): object => ({ request: { [EApiControllerRequestTarget.QUERY]: { filter: { fields, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT } } } });
const RANGE: ReadonlyArray<EFilterOperation> = [EFilterOperation.BETWEEN, EFilterOperation.GT, EFilterOperation.GTE, EFilterOperation.LT, EFilterOperation.LTE];

@ApiController<BigIntRangeEntryEntity>({ entity: BigIntRangeEntryEntity, name: "BigIntRangeEntries", path: "bigint-range/entries", routes: routesOf(typed({ "account.balance": { allowedOperations: [EFilterOperation.GTE], isEnabled: true }, amount: { allowedOperations: [EFilterOperation.EQ, ...RANGE], isEnabled: true } })) })
class BigIntRangeEntryController {
	@Inject(BigIntRangeEntryService)
	public readonly service!: BigIntRangeEntryService;
}

@ApiController<BigIntRangeAccountEntity>({ entity: BigIntRangeAccountEntity, name: "BigIntRangeAccounts", path: "bigint-range/accounts", routes: routesOf(typed({ "entries.amount": { allowedOperations: [EFilterOperation.BETWEEN, EFilterOperation.GT], isEnabled: true } })) })
class BigIntRangeAccountController {
	@Inject(BigIntRangeAccountService)
	public readonly service!: BigIntRangeAccountService;
}

@ApiController<BigIntRangeEntryEntity>({ entity: BigIntRangeEntryEntity, name: "BigIntRangeUntyped", path: "bigint-range/untyped", routes: routesOf({}) })
class BigIntRangeUntypedController {
	@Inject(BigIntRangeEntryService)
	public readonly service!: BigIntRangeEntryService;
}

@ApiController<BigIntRangeEntryEntity>({ entity: BigIntRangeEntryEntity, name: "BigIntRangeInherited", path: "bigint-range/inherited", routes: routesOf({ request: { [EApiControllerRequestTarget.QUERY]: { filter: { fields: { id: { allowedOperations: [EFilterOperation.EQ], isEnabled: true } }, unlistedFields: EApiControllerGetListQueryUnlistedFields.INHERIT } } } }) })
class BigIntRangeInheritedController {
	@Inject(BigIntRangeEntryService)
	public readonly service!: BigIntRangeEntryService;
}

const MAXIMUM: string = "9223372036854775807";
const MINIMUM: string = "-9223372036854775808";
// 2^53 and 2^53 + 1 are one number to JavaScript and to a double.
const DOUBLE_LIMIT: string = "9007199254740992";
const ABOVE_DOUBLE_LIMIT: string = "9007199254740993";
const ENTRIES: ReadonlyArray<[number, null | string, number]> = [
	[1, "9", 1],
	[2, "100000", 1],
	[3, "-5", 1],
	[4, DOUBLE_LIMIT, 2],
	[5, ABOVE_DOUBLE_LIMIT, 2],
	[6, MAXIMUM, 3],
	[7, MINIMUM, 3],
	[8, null, 3],
];

const CASES: ReadonlyArray<[string, string, Array<number>]> = [
	["entries", "amount[operator]=gt&amount[value]=99999", [2, 4, 5, 6]],
	["entries", "amount[operator]=gte&amount[value]=100000", [2, 4, 5, 6]],
	["entries", "amount[operator]=lt&amount[value]=9", [3, 7]],
	["entries", "amount[operator]=lte&amount[value]=9", [1, 3, 7]],
	["entries", "amount[operator]=between&amount[values]=-5&amount[values]=100000", [1, 2, 3]],
	["entries", `amount[operator]=gt&amount[value]=${DOUBLE_LIMIT}`, [5, 6]],
	["entries", `amount[operator]=gte&amount[value]=${ABOVE_DOUBLE_LIMIT}`, [5, 6]],
	["entries", `amount[operator]=lt&amount[value]=${ABOVE_DOUBLE_LIMIT}`, [1, 2, 3, 4, 7]],
	["entries", `amount[operator]=lte&amount[value]=${DOUBLE_LIMIT}`, [1, 2, 3, 4, 7]],
	["entries", `amount[operator]=between&amount[values]=${ABOVE_DOUBLE_LIMIT}&amount[values]=9223372036854775806`, [5]],
	["entries", `amount[operator]=gte&amount[value]=${MAXIMUM}`, [6]],
	["entries", `amount[operator]=lte&amount[value]=${MINIMUM}`, [7]],
	["entries", `account.balance[operator]=gte&account.balance[value]=${ABOVE_DOUBLE_LIMIT}`, [6, 7, 8]],
	["accounts", `entries.amount[operator]=gt&entries.amount[value]=${DOUBLE_LIMIT}`, [2, 3]],
	["accounts", `entries.amount[operator]=between&entries.amount[values]=${ABOVE_DOUBLE_LIMIT}&entries.amount[values]=${ABOVE_DOUBLE_LIMIT}`, [2]],
];

const REFUSED: ReadonlyArray<string> = ["9223372036854775808", "-9223372036854775809", "1.5", "1e5", "007", "-0", "+1", "abc", ""];

describe.each([
	{ databaseName: "SQLite", kind: "sqlite" },
	{ databaseName: "PostgreSQL 17", kind: "postgres" },
	{ databaseName: "MySQL 8.4", kind: "mysql" },
])("GET_LIST range filters on a bigint column held as text on $databaseName (E2E)", ({ kind }: { databaseName: string; kind: string }) => {
	let app: INestApplication | undefined;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
	let mysql: StartedMySqlContainer | undefined;
	let postgres: StartedPostgreSqlContainer | undefined;

	beforeAll(async () => {
		const entities: Array<new () => unknown> = [BigIntRangeAccountEntity, BigIntRangeEntryEntity];
		let connection: TypeOrmModuleOptions = { database: ":memory:", dropSchema: true, entities, synchronize: true, type: "better-sqlite3" };

		if (kind === "postgres") {
			postgres = await new PostgreSqlContainer("postgres:17-alpine").start();
			connection = { dropSchema: true, entities, synchronize: true, type: "postgres", url: postgres.getConnectionUri() };
		}

		if (kind === "mysql") {
			mysql = await new MySqlContainer("mysql:8.4").start();
			connection = { database: mysql.getDatabase(), dropSchema: true, entities, extra: { allowPublicKeyRetrieval: true }, host: mysql.getHost(), password: mysql.getUserPassword(), port: mysql.getPort(), synchronize: true, type: "mysql", username: mysql.getUsername() };
		}

		const moduleReference = await Test.createTestingModule({
			controllers: [BigIntRangeAccountController, BigIntRangeEntryController, BigIntRangeInheritedController, BigIntRangeUntypedController],
			imports: [TypeOrmModule.forRoot(connection), TypeOrmModule.forFeature(entities), ApiAuthorizationModule, ApiSubscriberModule],
			providers: [BigIntRangeAccountService, BigIntRangeEntryService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();

		await app.get(BigIntRangeAccountService).repository.insert([
			{ balance: "1", id: 1 },
			{ balance: DOUBLE_LIMIT, id: 2 },
			{ balance: ABOVE_DOUBLE_LIMIT, id: 3 },
		]);
		await app.get(BigIntRangeEntryService).repository.insert(ENTRIES.map(([id, amount, accountId]: [number, null | string, number]) => ({ account: { id: accountId }, amount, id })));
	}, 240_000);

	afterAll(async () => {
		await app?.close();
		await postgres?.stop();
		await mysql?.stop();
	});

	it.each(CASES)("%s: %s", async (path: string, query: string, ids: Array<number>) => {
		const response = await fastify.inject({ method: "GET", url: `/bigint-range/${path}?limit=50&page=1&${query}` });

		expect(response.statusCode).toBe(HttpStatus.OK);

		const body = response.json() as { items: Array<{ id: number }>; totalCount: number };

		expect(body.items.map(({ id }: { id: number }): number => id).sort((left: number, right: number): number => left - right)).toEqual(ids);
		expect(body.totalCount).toBe(ids.length);
	});

	it.each(REFUSED)("refuses the value %j with 400 before any comparison", async (value: string) => {
		for (const query of [`amount[operator]=gte&amount[value]=${encodeURIComponent(value)}`, `amount[operator]=between&amount[values]=1&amount[values]=${encodeURIComponent(value)}`]) {
			expect((await fastify.inject({ method: "GET", url: `/bigint-range/entries?limit=50&page=1&${query}` })).statusCode).toBe(HttpStatus.BAD_REQUEST);
		}
	});

	it.each(["inherited", "untyped"])("opens no range filter on a route that does not list one: %s", async (path: string) => {
		expect((await fastify.inject({ method: "GET", url: `/bigint-range/${path}?limit=50&page=1&amount[operator]=gte&amount[value]=1` })).statusCode).toBe(HttpStatus.BAD_REQUEST);
		expect((await fastify.inject({ method: "GET", url: `/bigint-range/${path}?limit=50&page=1&amount[operator]=eq&amount[value]=9` })).statusCode).toBe(HttpStatus.OK);
	});

	it("publishes the range operations and the text form of their values", () => {
		const document: OpenAPIObject = SwaggerModule.createDocument(app as INestApplication, new DocumentBuilder().build());
		const parameters = document.paths["/bigint-range/entries"]?.get?.parameters as unknown as Array<{ name: string; schema: { oneOf: Array<{ properties: { operator: { enum: Array<string> }; value?: object } }> } }>;
		const branches = parameters.find(({ name }: { name: string }): boolean => name === "amount")?.schema.oneOf ?? [];

		expect(branches.flatMap(({ properties }: { properties: { operator: { enum: Array<string> } } }): Array<string> => properties.operator.enum).sort()).toEqual([...RANGE, EFilterOperation.EQ].sort());
		expect(branches.find(({ properties }: { properties: { operator: { enum: Array<string> } } }): boolean => properties.operator.enum[0] === EFilterOperation.GTE)?.properties.value).toMatchObject({ type: "string" });
	});
});

describe("GET_LIST range filters on integer text over another column (E2E)", () => {
	it.each<[string, ColumnType]>([
		["a text column", "varchar"],
		["a numeric column", "numeric"],
		["a 32-bit column", "int"],
	])("refuses %s when the controller is declared", (_name: string, type: ColumnType) => {
		@Entity(`bigint_range_refused_${String(type)}`)
		class RefusedEntity {
			@describeInteger("id")
			@PrimaryColumn({ type: "int" })
			public id!: number;

			@Column({ type })
			@describeBigInt("amount")
			public amount!: string;
		}

		const declare = (operation: EFilterOperation): void => {
			class RefusedController {
				public service!: never;
			}

			ApiController<RefusedEntity>({ entity: RefusedEntity, name: `Refused${String(type)}${operation}`, path: `bigint-range/refused-${String(type)}-${operation}`, routes: routesOf(typed({ amount: { allowedOperations: [operation], isEnabled: true } })) })(RefusedController);
		};

		for (const operation of RANGE) {
			expect(() => declare(operation)).toThrow(`GET_LIST filter operation "${operation}" is incompatible with field "amount"`);
		}

		expect(() => declare(EFilterOperation.EQ)).not.toThrow();
	});

	it.each<[string, () => PropertyDecorator]>([
		["a computed column", (): PropertyDecorator => VirtualColumn({ query: (): string => "SELECT 1", type: "bigint" })],
		["an array column", (): PropertyDecorator => Column({ array: true, type: "bigint" })],
		["an unsigned column", (): PropertyDecorator => Column({ type: "bigint", unsigned: true })],
	])("refuses %s, which only shares the type name", (name: string, column: () => PropertyDecorator) => {
		@Entity(`bigint_range_shape_${name.replaceAll(" ", "_")}`)
		class ShapeEntity {
			@describeInteger("id")
			@PrimaryColumn({ type: "int" })
			public id!: number;

			@column()
			@describeBigInt("amount")
			public amount!: string;
		}

		class ShapeController {
			public service!: never;
		}

		expect(() => ApiController<ShapeEntity>({ entity: ShapeEntity, name: `Shape ${name}`, path: "bigint-range/shape", routes: routesOf(typed({ amount: { allowedOperations: [EFilterOperation.GTE], isEnabled: true } })) })(ShapeController)).toThrow('GET_LIST filter operation "gte" is incompatible with field "amount"');
	});

	it.each<[string, string, boolean]>([
		["canonical text", MAXIMUM, true],
		["text that is no number", "abc", false],
		["a fraction", "1.5", false],
		["a value past 64 bits", "9223372036854775808", false],
	])("checks a configured value when the controller is declared: %s", (_name: string, value: string, isAccepted: boolean) => {
		const declare = (entity: new () => object, fields: object): (() => void) => {
			class ConfiguredController {
				public service!: never;
			}

			return (): void => void ApiController({ entity, name: `Configured${value}`, path: "bigint-range/configured", routes: routesOf(typed(fields)) } as never)(ConfiguredController);
		};
		const direct: () => void = declare(BigIntRangeEntryEntity, { amount: { allowedOperations: [EFilterOperation.LT], defaultCondition: { operator: EFilterOperation.LT, value }, isEnabled: true, missingBehavior: EApiControllerGetListQueryFilterMissingBehavior.USE_DEFAULT } });
		const related: () => void = declare(BigIntRangeAccountEntity, { "entries.id": { allowedOperations: [EFilterOperation.EQ], isEnabled: true, relationConditions: [{ field: "amount", operator: EFilterOperation.LT, value }] } });

		if (isAccepted) {
			expect(direct).not.toThrow();
			expect(related).not.toThrow();
		} else {
			expect(direct).toThrow("has an invalid typed value");
			expect(related).toThrow("has an invalid typed value");
		}
	});

	it("leaves a configured value of a text operation to the column, as before range filters", () => {
		@Entity("bigint_range_priced")
		class PricedEntity {
			@describeInteger("id")
			@PrimaryColumn({ type: "int" })
			public id!: number;

			@Column({ transformer: { from: (stored: string): string => (Number(stored) / 100).toFixed(2), to: (price: string): string => String(Math.round(Number(price) * 100)) }, type: "bigint" })
			@describeBigInt("price")
			public price!: string;
		}

		class PricedController {
			public service!: never;
		}

		expect(() => ApiController<PricedEntity>({ entity: PricedEntity, name: "BigIntRangePriced", path: "bigint-range/priced", routes: routesOf(typed({ price: { allowedOperations: [EFilterOperation.EQ], defaultCondition: { operator: EFilterOperation.EQ, value: "12.50" }, isEnabled: true, missingBehavior: EApiControllerGetListQueryFilterMissingBehavior.USE_DEFAULT } })) })(PricedController)).not.toThrow();
	});
});
