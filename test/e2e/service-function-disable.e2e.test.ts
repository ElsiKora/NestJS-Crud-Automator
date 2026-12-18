import "reflect-metadata";

import type { ArgumentsHost, ExceptionFilter, INestApplication, Type } from "@nestjs/common";
import type { DataSource, Repository } from "typeorm";

import { Catch, HttpStatus, Inject, RequestMethod, Scope } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, PrimaryColumn } from "typeorm";
import { afterEach, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiRouteCustom, ApiService, ApiServiceBase, ApiSubscriberModule, EApiFunctionTransactionMode, EApiFunctionType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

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

@ApiService<ServiceFunctionDisableItemEntity>({ entity: ServiceFunctionDisableItemEntity, functions: { [EApiFunctionType.GET]: { generation: { isEnabled: false } } } })
class ReadlessItemService extends ApiServiceBase<ServiceFunctionDisableItemEntity> {
	public constructor(@InjectRepository(ServiceFunctionDisableItemEntity) public readonly repository: Repository<ServiceFunctionDisableItemEntity>) {
		super();
	}
}

@ApiService<ServiceFunctionDisableItemEntity>({ entity: ServiceFunctionDisableItemEntity })
class FullItemService extends ApiServiceBase<ServiceFunctionDisableItemEntity> {
	public constructor(@InjectRepository(ServiceFunctionDisableItemEntity) public readonly repository: Repository<ServiceFunctionDisableItemEntity>) {
		super();
	}
}

// A child of a service that generates every function: it disables the writes for itself.
@ApiService<ServiceFunctionDisableItemEntity>({
	entity: ServiceFunctionDisableItemEntity,
	functions: {
		[EApiFunctionType.CREATE]: { generation: { isEnabled: false } },
		[EApiFunctionType.DELETE]: { generation: { isEnabled: false } },
		[EApiFunctionType.UPDATE]: { generation: { isEnabled: false } },
	},
})
class InheritedReadOnlyItemService extends FullItemService {}

// A child of a service that disables GET: it generates every function for itself.
@ApiService<ServiceFunctionDisableItemEntity>({ entity: ServiceFunctionDisableItemEntity })
class InheritedFullItemService extends ReadlessItemService {}

@Catch()
class ServiceFunctionDisableCaptureFilter implements ExceptionFilter {
	public static captured: unknown;

	public catch(exception: unknown, host: ArgumentsHost): void {
		ServiceFunctionDisableCaptureFilter.captured = exception;
		void host.switchToHttp().getResponse<{ code: (status: number) => { send: (body: unknown) => void } }>().code(500).send({ statusCode: 500 });
	}
}

/**
 * Builds a controller over a service that serves only the given routes.
 * @param {Type<unknown>} serviceType - Service the controller injects.
 * @param {ReadonlyArray<EApiRouteType>} routeTypes - Generated routes the controller serves.
 * @param {boolean} [hasResponseRelations] - Whether the controller adds a custom route that reloads its response with relations.
 * @returns {Type<unknown>} Controller class.
 */
function createServiceController(serviceType: Type<unknown>, routeTypes: ReadonlyArray<EApiRouteType>, hasResponseRelations: boolean = false): Type<unknown> {
	class ItemController {
		public readonly service!: ApiServiceBase<ServiceFunctionDisableItemEntity> & { repository: Repository<ServiceFunctionDisableItemEntity> };

		public async first(): Promise<ServiceFunctionDisableItemEntity | null> {
			return await this.service.repository.findOne({ where: { id: ITEM_ID } });
		}
	}

	Inject(serviceType)(ItemController.prototype, "service");

	if (hasResponseRelations) {
		const descriptor: PropertyDescriptor = Object.getOwnPropertyDescriptor(ItemController.prototype, "first") as PropertyDescriptor;

		ApiRouteCustom<ServiceFunctionDisableItemEntity>({
			relations: { response: { load: { include: { name: true } } } },
			resource: { action: "custom.first", entity: ServiceFunctionDisableItemEntity },
			response: { status: HttpStatus.OK, type: undefined },
			route: { method: RequestMethod.GET, path: "first" },
		} as never)(ItemController.prototype, "first", descriptor);
		Object.defineProperty(ItemController.prototype, "first", descriptor);
	}

	const routes: Record<string, object> = Object.fromEntries(Object.values(EApiRouteType).map((routeType: EApiRouteType): [string, object] => [routeType, routeTypes.includes(routeType) ? {} : { generation: { isEnabled: false } }]));

	return ApiController<ServiceFunctionDisableItemEntity>({ entity: ServiceFunctionDisableItemEntity, name: "Items", path: "items", routes } as never)(ItemController) as Type<unknown>;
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

	/**
	 * Starts an application over one controller and the given providers.
	 * @param {Type<unknown>} controller - Controller class.
	 * @param {Array<unknown>} providers - Providers of the module.
	 * @returns {Promise<INestApplication>} The initialized application.
	 */
	const startWith = async (controller: Type<unknown>, providers: Array<unknown>): Promise<INestApplication> => {
		const moduleReference = await Test.createTestingModule({
			controllers: [controller],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: [ServiceFunctionDisableItemEntity], logging: false, synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([ServiceFunctionDisableItemEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: providers as never,
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		await app.init();

		return app;
	};

	it("names the disabled function at request time on a request-scoped controller, which no startup hook reaches", async () => {
		ServiceFunctionDisableCaptureFilter.captured = undefined;
		const application: INestApplication = await startWith(createServiceController(ReadOnlyItemService, [EApiRouteType.GET, EApiRouteType.DELETE]), [
			{ provide: ReadOnlyItemService, scope: Scope.REQUEST, useClass: ReadOnlyItemService },
			{ provide: APP_FILTER, useClass: ServiceFunctionDisableCaptureFilter },
		]);
		const fastify: { inject: (options: { method: string; url: string }) => Promise<{ statusCode: number }> } = application.getHttpAdapter().getInstance();
		const repository: Repository<ServiceFunctionDisableItemEntity> = application.get<DataSource>(getDataSourceToken()).getRepository(ServiceFunctionDisableItemEntity);

		await repository.insert({ id: ITEM_ID, name: "Item" });

		const response = await fastify.inject({ method: "DELETE", url: `/items/${ITEM_ID}` });

		expect(response.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
		expect(ServiceFunctionDisableCaptureFilter.captured).toBeInstanceOf(Error);
		expect((ServiceFunctionDisableCaptureFilter.captured as Error).message).toContain('Function "ReadOnlyItemService.delete" is disabled: @ApiService sets functions.delete.generation.isEnabled to false');
		expect((ServiceFunctionDisableCaptureFilter.captured as Error).message).not.toContain("not protected by its built-in decorator");
		expect(await repository.find()).toEqual([{ id: ITEM_ID, name: "Item" }]);
	});

	it("refuses at startup a custom route whose response relations reload the row through a disabled GET", async () => {
		await expect(startWith(createServiceController(ReadlessItemService, [], true), [ReadlessItemService])).rejects.toThrow('Custom route ItemController.first relations.response.load.include reloads each response row with its relations through the GET function of the controller service (service "ReadlessItemService"), but @ApiService disables that function with functions.get.generation.isEnabled: false. Enable the function, or leave relations.response.load.include out.');
	});

	it("starts the same custom route over a service that generates GET", async () => {
		await expect(startWith(createServiceController(FullItemService, [], true), [FullItemService])).resolves.toBeDefined();
	});

	it("serves a child service that disables the writes its parent generates", async () => {
		const application: INestApplication = await startWith(createServiceController(InheritedReadOnlyItemService, [EApiRouteType.GET]), [InheritedReadOnlyItemService]);
		const fastify: { inject: (options: { method: string; url: string }) => Promise<{ body: string; json: () => unknown; statusCode: number }> } = application.getHttpAdapter().getInstance();
		const service: InheritedReadOnlyItemService = application.get(InheritedReadOnlyItemService);

		await application.get<DataSource>(getDataSourceToken()).getRepository(ServiceFunctionDisableItemEntity).insert({ id: ITEM_ID, name: "Item" });

		const read = await fastify.inject({ method: "GET", url: `/items/${ITEM_ID}` });

		expect(read.statusCode, read.body).toBe(HttpStatus.OK);
		await expect(service.create({ id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2", name: "Created" })).rejects.toThrow('Function "InheritedReadOnlyItemService.create" is disabled');
		await expect(startWith(createServiceController(InheritedReadOnlyItemService, [EApiRouteType.GET, EApiRouteType.CREATE]), [InheritedReadOnlyItemService])).rejects.toThrow('route "create" writes through the CREATE function of service "InheritedReadOnlyItemService", but @ApiService disables that function');
	});

	it("serves every route of a child service whose parent disables GET", async () => {
		const application: INestApplication = await startWith(createServiceController(InheritedFullItemService, [EApiRouteType.CREATE, EApiRouteType.GET]), [InheritedFullItemService]);
		const fastify: { inject: (options: { method: string; payload?: object; url: string }) => Promise<{ body: string; json: () => unknown; statusCode: number }> } = application.getHttpAdapter().getInstance();

		const created = await fastify.inject({ method: "POST", payload: { id: ITEM_ID, name: "Item" }, url: "/items" });
		const read = await fastify.inject({ method: "GET", url: `/items/${ITEM_ID}` });

		expect(created.statusCode, created.body).toBe(HttpStatus.CREATED);
		expect(read.statusCode, read.body).toBe(HttpStatus.OK);
		expect(read.json()).toEqual({ id: ITEM_ID, name: "Item" });
	});
});
