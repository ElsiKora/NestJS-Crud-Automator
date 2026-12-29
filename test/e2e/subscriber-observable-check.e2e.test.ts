import "reflect-metadata";

import type { INestApplication, Provider, Type } from "@nestjs/common";

import { Controller, HttpStatus, Injectable, RequestMethod, Scope } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { Entity, PrimaryColumn } from "typeorm";
import { afterEach, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiControllerObservable, ApiFunctionCustom, ApiFunctionSubscriber, ApiFunctionSubscriberBase, ApiRouteCustom, ApiRouteSubscriber, ApiRouteSubscriberBase, ApiService, ApiServiceBase, ApiServiceObservable, ApiSubscriberModule, apiSubscriberRegistry } from "../../src/index";

@Entity("observable_check_items")
class ObservableCheckEntity {
	@PrimaryColumn()
	public id!: string;
}

@Entity("observable_check_others")
class ObservableCheckOtherEntity {
	@PrimaryColumn()
	public id!: string;
}

const route = (path: string, entity: new () => object = ObservableCheckEntity) => ApiRouteCustom({ resource: { action: `observable-check.${path}`, entity }, response: { status: HttpStatus.OK, type: undefined }, route: { method: RequestMethod.POST, path } } as never) as MethodDecorator;

@Controller("observable-check-plain")
class PlainController {
	@route("plain")
	public plain(): void {}
}

@ApiControllerObservable()
@Controller("observable-check-marked")
class MarkedController {
	@route("marked")
	public marked(): void {}
}

@Controller("observable-check-other")
class OtherController {
	@route("other", ObservableCheckOtherEntity)
	public other(): void {}
}

@Injectable()
@ApiService({ entity: ObservableCheckEntity })
class PlainService extends ApiServiceBase<ObservableCheckEntity> {
	public readonly repository!: never;
}

@Injectable({ scope: Scope.REQUEST })
class PlainRequestService {
	public readonly repository!: never;

	@ApiFunctionCustom({ action: "observable-check.run", entity: ObservableCheckEntity })
	public async run(): Promise<void> {}
}

@ApiServiceObservable()
@Injectable()
@ApiService({ entity: ObservableCheckEntity })
class MarkedService extends ApiServiceBase<ObservableCheckEntity> {
	public readonly repository!: never;
}

@Injectable()
class MarkedChildService extends MarkedService {}

@ApiServiceObservable()
@Injectable()
class MarkedOwnExecutorService {}

abstract class SharedBaseService {
	public readonly repository!: never;

	@ApiFunctionCustom({ action: "observable-check.shared", entity: ObservableCheckOtherEntity })
	public async shared(): Promise<void> {}
}

// Its subscribers are looked up by the entity of its repository, not by the one its inherited method names.
@ApiServiceObservable()
@Injectable()
class MarkedNarrowedService extends SharedBaseService {
	public override readonly repository: never = { target: ObservableCheckEntity } as never;
}

@Injectable()
@ApiService({ entity: ObservableCheckOtherEntity })
class PlainOtherChildService extends PlainService {}

class PlainHolder {}

const throwOnRead = (): never => {
	throw new Error("read before it is ready");
};

// A TypeORM repository answers `metadata` through a getter, which throws until its DataSource is initialized.
const UNREADY_REPOSITORY: object = Object.defineProperty({ target: ObservableCheckEntity }, "metadata", { enumerable: true, get: throwOnRead });
const THROWING_PROXY: object = new Proxy({}, { get: throwOnRead, getOwnPropertyDescriptor: throwOnRead, ownKeys: throwOnRead });

@ApiFunctionSubscriber({ entity: ObservableCheckEntity })
@Injectable()
class FunctionSubscriber extends ApiFunctionSubscriberBase<ObservableCheckEntity> {}

@ApiRouteSubscriber({ entity: ObservableCheckEntity })
@Injectable()
class EntityRouteSubscriber extends ApiRouteSubscriberBase<ObservableCheckEntity> {}

@ApiRouteSubscriber({ controllers: [MarkedController, (): typeof PlainController => PlainController], entity: ObservableCheckEntity })
@Injectable()
class NamedRouteSubscriber extends ApiRouteSubscriberBase<ObservableCheckEntity> {}

@ApiRouteSubscriber({ controllers: [MarkedController, (): typeof MarkedController => MarkedController], entity: ObservableCheckEntity })
@Injectable()
class NamedMarkedRouteSubscriber extends ApiRouteSubscriberBase<ObservableCheckEntity> {}

@ApiRouteSubscriber({ controllers: [(): never => undefined as never], entity: ObservableCheckEntity })
@Injectable()
class UnresolvedRouteSubscriber extends ApiRouteSubscriberBase<ObservableCheckEntity> {}

describe("Startup check of subscribers that never run (E2E)", () => {
	let app: INestApplication | undefined;

	const start = async (providers: Array<Provider>, controllers: Array<Type<unknown>> = []): Promise<void> => {
		app = (await Test.createTestingModule({ controllers, imports: [ApiAuthorizationModule, ApiSubscriberModule], providers }).compile()).createNestApplication(new FastifyAdapter(), { logger: false });
		await app.init();
	};

	const registered = (): number => apiSubscriberRegistry.getFunctionSubscribers(ObservableCheckEntity).length + apiSubscriberRegistry.getRouteSubscribers(ObservableCheckEntity, MarkedController).length;

	afterEach(async () => {
		await app?.close();
		app = undefined;
		expect(registered()).toBe(0);
	});

	it.each<[string, Array<Provider>, Array<Type<unknown>>, Array<string>]>([
		["a named controller without the mark, beside a marked one", [NamedRouteSubscriber], [MarkedController, PlainController], ['Route subscriber "NamedRouteSubscriber" never runs for controller "PlainController", which is not observable. Add @ApiControllerObservable() to "PlainController"']],
		["a named controller this application does not even register", [NamedRouteSubscriber], [], ['never runs for controller "PlainController"']],
		["a named controller that resolves to nothing", [UnresolvedRouteSubscriber], [MarkedController], ['Route subscriber "UnresolvedRouteSubscriber" never runs for controllers[0], which resolves to no class']],
		["an entity whose only controller has no mark", [EntityRouteSubscriber], [PlainController, OtherController], ['Route subscriber "EntityRouteSubscriber" never runs: no controller of entity "ObservableCheckEntity" is observable. Add @ApiControllerObservable() to "PlainController"']],
		["an entity whose services have no mark, a request-scoped one included", [FunctionSubscriber, PlainService, PlainRequestService], [], ['Function subscriber "FunctionSubscriber" never runs: no service of entity "ObservableCheckEntity" is observable. Add @ApiServiceObservable() to "PlainService" or "PlainRequestService"']],
		["several silent subscribers at once", [FunctionSubscriber, EntityRouteSubscriber, PlainService], [PlainController], ['"FunctionSubscriber" never runs', '"EntityRouteSubscriber" never runs']],
	])("refuses to start with %s, and registers no subscriber", async (_case: string, providers: Array<Provider>, controllers: Array<Type<unknown>>, messages: Array<string>) => {
		const error: unknown = await start(providers, controllers).catch((caught: unknown): unknown => caught);

		expect(error).toBeInstanceOf(Error);

		for (const message of messages) {
			expect((error as Error).message).toContain(message);
		}

		expect(registered()).toBe(0);
	});

	it.each<[string, Array<Provider>, Array<Type<unknown>>]>([
		["every named controller marked", [NamedMarkedRouteSubscriber], [MarkedController, PlainController]],
		["one marked controller of the entity beside one without the mark", [EntityRouteSubscriber], [MarkedController, PlainController]],
		["one marked service of the entity beside one without the mark", [FunctionSubscriber, MarkedService, PlainService], []],
		["a service that inherits the entity and the mark", [FunctionSubscriber, MarkedChildService], []],
		["no controller and no service of the entity, as in a worker", [FunctionSubscriber, EntityRouteSubscriber], [OtherController]],
		["a service replaced by a plain value, as in a test", [FunctionSubscriber, { provide: PlainService, useValue: {} }], []],
		["a marked service whose repository narrows the entity", [FunctionSubscriber, MarkedNarrowedService, PlainService], []],
		["a marked service built per request by a factory", [FunctionSubscriber, { provide: MarkedService, scope: Scope.REQUEST, useFactory: (): MarkedService => new MarkedService() }, PlainService], []],
		["marked services a factory returns in a record or a list", [FunctionSubscriber, { provide: "SERVICES", useFactory: (): object => ({ marked: new MarkedService() }) }, PlainService], []],
		["a marked service whose repository has no metadata yet", [FunctionSubscriber, { provide: MarkedService, useFactory: (): MarkedService => Object.assign(new MarkedService(), { repository: UNREADY_REPOSITORY }) }], []],
		["providers that throw when they are read", [FunctionSubscriber, MarkedService, { provide: "LAZY", useValue: { client: THROWING_PROXY } }, { provide: "HOLDER", useFactory: (): object => Object.assign(new PlainHolder(), { repository: UNREADY_REPOSITORY }) }], []],
		["a marked service replaced by a mock", [FunctionSubscriber, { provide: MarkedService, useValue: {} }, PlainService], []],
		["only a service that replaced the entity of its parent", [FunctionSubscriber, PlainOtherChildService], []],
		["a marked class that runs the subscribers itself", [FunctionSubscriber, MarkedOwnExecutorService, PlainService], []],
	])("starts with %s", async (_case: string, providers: Array<Provider>, controllers: Array<Type<unknown>>) => {
		await expect(start(providers, controllers)).resolves.toBeUndefined();
		expect(registered()).toBeGreaterThan(0);
	});
});
