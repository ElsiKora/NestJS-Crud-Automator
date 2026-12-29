import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedMySqlContainer } from "@testcontainers/mysql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { MySqlContainer } from "@testcontainers/mysql";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, Repository } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType, EFilterOperation } from "../../src/index";

const describeInteger = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 1000, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER });
const describeText = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "a", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^.*$/", type: EApiPropertyDescribeType.STRING });

@Entity("list_text_owners")
class ListTextOwnerEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@Column({ length: 32, type: "varchar" })
	@describeText("name")
	public name!: string;
}

@Entity("list_text_items")
class ListTextItemEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@Column({ length: 32, type: "varchar" })
	@describeText("name")
	public name!: string;

	@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => ListTextOwnerEntity)
	public owner!: ListTextOwnerEntity;
}

@Injectable()
@ApiService({ entity: ListTextItemEntity })
class ListTextItemService extends ApiServiceBase<ListTextItemEntity> {
	@InjectRepository(ListTextItemEntity)
	public readonly repository!: Repository<ListTextItemEntity>;
}

const off = { generation: { isEnabled: false } } as const;
const routesOf = (getList: object): never => ({ [EApiRouteType.CREATE]: off, [EApiRouteType.DELETE]: off, [EApiRouteType.GET]: off, [EApiRouteType.GET_LIST]: getList, [EApiRouteType.PARTIAL_UPDATE]: off, [EApiRouteType.UPDATE]: off }) as never;

@ApiController<ListTextItemEntity>({ entity: ListTextItemEntity, name: "ListTextUntyped", path: "list-text/untyped", routes: routesOf({}) })
class ListTextUntypedController {
	@Inject(ListTextItemService)
	public readonly service!: ListTextItemService;
}

// The same fields through a typed filter plan, which compiles its operators in another place.
@ApiController<ListTextItemEntity>({ entity: ListTextItemEntity, name: "ListTextTyped", path: "list-text/typed", routes: routesOf({ request: { [EApiControllerRequestTarget.QUERY]: { filter: { fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.INHERIT } } } }) })
class ListTextTypedController {
	@Inject(ListTextItemService)
	public readonly service!: ListTextItemService;
}

const ITEMS: ReadonlyArray<[number, string]> = [
	[1, "alpha"],
	[2, "ALPHA"],
	[3, "beta"],
	[4, "a%a"],
	[5, "gamma"],
];

const one = (operation: EFilterOperation, value: string, field: string = "name"): string => `${field}[operator]=${operation}&${field}[value]=${encodeURIComponent(value)}`;
const many = (operation: EFilterOperation, values: Array<string>, field: string = "name"): string => [`${field}[operator]=${operation}`, ...values.map((value: string): string => `${field}[values]=${encodeURIComponent(value)}`)].join("&");

// The case-insensitive operations and their negations; the exact ones follow the collation of the column on MySQL.
const CASES: ReadonlyArray<[string, Array<number>]> = [
	[one(EFilterOperation.EQL, "Alpha"), [1, 2]],
	[one(EFilterOperation.NEL, "Alpha"), [3, 4, 5]],
	[many(EFilterOperation.INL, ["Alpha"]), [1, 2]],
	[many(EFilterOperation.INL, ["Alpha", "BETA"]), [1, 2, 3]],
	[many(EFilterOperation.INL, ["A%A"]), [4]],
	[many(EFilterOperation.INL, ["nobody"]), []],
	[many(EFilterOperation.NOTINL, ["Alpha"]), [3, 4, 5]],
	[many(EFilterOperation.NOTINL, ["Alpha", "BETA"]), [4, 5]],
	[many(EFilterOperation.NOTINL, ["A%A"]), [1, 2, 3, 5]],
	[many(EFilterOperation.NOTINL, ["nobody"]), [1, 2, 3, 4, 5]],
	[many(EFilterOperation.IN, ["beta", "gamma"]), [3, 5]],
	[many(EFilterOperation.NOTIN, ["beta", "gamma"]), [1, 2, 4]],
	[one(EFilterOperation.CONTL, "MM"), [5]],
	[one(EFilterOperation.STARTSL, "AL"), [1, 2]],
	[one(EFilterOperation.ENDSL, "TA"), [3]],
	[many(EFilterOperation.INL, ["OWNER one"], "owner.name"), [1, 2, 3]],
	[many(EFilterOperation.NOTINL, ["OWNER one"], "owner.name"), [4, 5]],
];

describe.each([
	{ databaseName: "SQLite", kind: "sqlite" },
	{ databaseName: "PostgreSQL 17", kind: "postgres" },
	{ databaseName: "MySQL 8.4", kind: "mysql" },
])("GET_LIST text operations keep the same rows with and without a filter plan on $databaseName (E2E)", ({ kind }: { databaseName: string; kind: string }) => {
	let app: INestApplication | undefined;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
	let mysql: StartedMySqlContainer | undefined;
	let postgres: StartedPostgreSqlContainer | undefined;

	beforeAll(async () => {
		const entities: Array<new () => unknown> = [ListTextItemEntity, ListTextOwnerEntity];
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
			controllers: [ListTextTypedController, ListTextUntypedController],
			imports: [TypeOrmModule.forRoot(connection), TypeOrmModule.forFeature(entities), ApiAuthorizationModule, ApiSubscriberModule],
			providers: [ListTextItemService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();

		const { manager } = app.get(ListTextItemService).repository;

		await manager.insert(ListTextOwnerEntity, [
			{ id: 1, name: "Owner One" },
			{ id: 2, name: "Owner Two" },
		]);
		await manager.insert(
			ListTextItemEntity,
			ITEMS.map(([id, name]: [number, string]) => ({ id, name, owner: { id: id <= 3 ? 1 : 2 } })),
		);
	}, 240_000);

	afterAll(async () => {
		await app?.close();
		await postgres?.stop();
		await mysql?.stop();
	});

	describe.each(["untyped", "typed"])("%s route", (path: string) => {
		it.each(CASES)("%s", async (query: string, ids: Array<number>) => {
			const response = await fastify.inject({ method: "GET", url: `/list-text/${path}?limit=50&page=1&${query}` });

			expect(response.statusCode).toBe(HttpStatus.OK);

			const body = response.json() as { items: Array<{ id: number }>; totalCount: number };

			expect(body.items.map(({ id }: { id: number }): number => id).sort((left: number, right: number): number => left - right)).toEqual(ids);
			expect(body.totalCount).toBe(ids.length);
		});
	});
});
