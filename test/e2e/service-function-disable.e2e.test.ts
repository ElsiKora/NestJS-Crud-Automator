import "reflect-metadata";

import type { INestApplication, Type } from "@nestjs/common";
import type { DataSource, Repository } from "typeorm";

import { HttpStatus, Inject } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, PrimaryColumn } from "typeorm";
import { afterEach, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiFunctionTransactionMode, EApiFunctionType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

const ITEM_ID: string = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1";

@Entity("e2e_service_function_disable_items")
class ServiceFunctionDisableItemEntity {
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ApiPropertyDescribe({ description: "name", exampleValue: "Item", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[A-Za-z]+$/", type: EApiPropertyDescribeType.STRING })
	@Column({ type: "varchar" })
	public name!: string;
}

@ApiService<ServiceFunctionDisableItemEntity>({
	entity: ServiceFunctionDisableItemEntity,
	functions: {
		[EApiFunctionType.CREATE]: { generation: { isEnabled: false } },
		[EApiFunctionType.DELETE]: { generation: { isEnabled: false } },
		[EApiFunctionType.GET]: { transaction: { mode: EApiFunctionTransactionMode.SUPPORTS } },
		[EApiFunctionType.UPDATE]: { generation: { isEnabled: false } },
	},
})
class ReadOnlyItemService extends ApiServiceBase<ServiceFunctionDisableItemEntity> {
	public constructor(@InjectRepository(ServiceFunctionDisableItemEntity) public readonly repository: Repository<ServiceFunctionDisableItemEntity>) {
		super();
	}
}

/**
 * Builds a controller over the read-only service that serves only the given routes.
 * @param {ReadonlyArray<EApiRouteType>} routeTypes - Generated routes the controller serves.
 * @returns {Type<unknown>} Controller class.
 */
function createController(routeTypes: ReadonlyArray<EApiRouteType>): Type<unknown> {
	class ReadOnlyItemController {
		public readonly service!: ReadOnlyItemService;
	}

	Inject(ReadOnlyItemService)(ReadOnlyItemController.prototype, "service");

	const routes: Record<string, object> = Object.fromEntries(Object.values(EApiRouteType).map((routeType: EApiRouteType): [string, object] => [routeType, routeTypes.includes(routeType) ? {} : { generation: { isEnabled: false } }]));

	return ApiController<ServiceFunctionDisableItemEntity>({ entity: ServiceFunctionDisableItemEntity, name: "ReadOnlyItems", path: "read-only-items", routes } as never)(ReadOnlyItemController) as Type<unknown>;
}

describe("A service that disables functions with generation.isEnabled: false (E2E)", () => {
	let app: INestApplication | undefined;

	const start = async (routeTypes: ReadonlyArray<EApiRouteType>): Promise<INestApplication> => {
		const moduleReference = await Test.createTestingModule({
			controllers: [createController(routeTypes)],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: [ServiceFunctionDisableItemEntity], logging: false, synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([ServiceFunctionDisableItemEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [ReadOnlyItemService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();

		return app;
	};

	afterEach(async () => {
		await app?.close();
		app = undefined;
	});

	it("serves the read routes and refuses every write through the service without touching the table", async () => {
		const application: INestApplication = await start([EApiRouteType.GET, EApiRouteType.GET_LIST]);
		const fastify: { inject: (options: { method: string; url: string }) => Promise<{ body: string; json: () => unknown; statusCode: number }> } = application.getHttpAdapter().getInstance();
		const repository: Repository<ServiceFunctionDisableItemEntity> = application.get<DataSource>(getDataSourceToken()).getRepository(ServiceFunctionDisableItemEntity);
		const service: ReadOnlyItemService = application.get(ReadOnlyItemService);

		await repository.insert({ id: ITEM_ID, name: "Item" });

		const read = await fastify.inject({ method: "GET", url: `/read-only-items/${ITEM_ID}` });

		expect(read.statusCode, read.body).toBe(HttpStatus.OK);
		expect(read.json()).toEqual({ id: ITEM_ID, name: "Item" });

		const list = await fastify.inject({ method: "GET", url: "/read-only-items?limit=10&page=1" });

		expect(list.statusCode, list.body).toBe(HttpStatus.OK);
		expect(list.json()).toMatchObject({ items: [{ id: ITEM_ID, name: "Item" }], totalCount: 1 });

		const writeOnly: Pick<ReadOnlyItemService, "create" | "delete" | "update"> = service;

		await expect(writeOnly.create({ id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2", name: "Created" })).rejects.toThrow('Function "ReadOnlyItemService.create" is disabled: @ApiService sets functions.create.generation.isEnabled to false');
		await expect(writeOnly.update({ id: ITEM_ID }, { name: "Changed" })).rejects.toThrow('Function "ReadOnlyItemService.update" is disabled');
		await expect(writeOnly.delete({ id: ITEM_ID })).rejects.toThrow('Function "ReadOnlyItemService.delete" is disabled');
		expect(await repository.find()).toEqual([{ id: ITEM_ID, name: "Item" }]);
		await expect(service.getMany({ where: { id: ITEM_ID } })).resolves.toEqual([{ id: ITEM_ID, name: "Item" }]);
	});

	it.each<[EApiRouteType, string, string]>([
		[EApiRouteType.CREATE, "writes through", "CREATE"],
		[EApiRouteType.DELETE, "writes through", "DELETE"],
		[EApiRouteType.PARTIAL_UPDATE, "writes through", "UPDATE"],
		[EApiRouteType.UPDATE, "writes through", "UPDATE"],
	])("refuses at startup an enabled %s route that needs a disabled function", async (routeType: EApiRouteType, purpose: string, name: string) => {
		await expect(start([EApiRouteType.GET, routeType])).rejects.toThrow(`Controller "ReadOnlyItemController" route "${routeType}" ${purpose} the ${name} function of service "ReadOnlyItemService", but @ApiService disables that function with functions.${name === "UPDATE" ? "update" : name.toLowerCase()}.generation.isEnabled: false. Disable the route with routes.${routeType}.generation.isEnabled: false, or enable the function.`);
	});
});
