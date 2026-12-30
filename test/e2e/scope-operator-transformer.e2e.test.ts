import "reflect-metadata";

import type { ExecutionContext, INestApplication } from "@nestjs/common";

import { HttpStatus, Inject, Injectable, Module } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, In, JoinColumn, ManyToOne, MoreThan, PrimaryColumn, Repository } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiAuthorizationPolicy, ApiAuthorizationPolicyBase, ApiController, ApiControllerSecurable, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, AuthorizationResolveDefaultPrincipal, EApiAuthenticationType, EApiAuthorizationMode, EApiFunctionTransactionMode, EApiFunctionType, EApiFunctionUpdatePersistenceMode, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType } from "../../src/index";

// Whole units in the entity, a hundred times as much in the database: a scope of 2 transformed twice names the row of 200.
const CENTS = { from: (stored: number): number => stored / 100, to: (units: unknown): unknown => (typeof units === "number" ? units * 100 : units) };

const describeInteger = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 100_000, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER });
const describeText = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "a", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING });

@Entity("scope_operator_owners")
class ScopeOperatorOwnerEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;
}

@Entity("scope_operator_items")
class ScopeOperatorItemEntity {
	@describeInteger("id")
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@describeInteger("part")
	@PrimaryColumn({ type: "int" })
	public part!: number;

	@Column({ length: 32, type: "varchar" })
	@describeText("name")
	public name!: string;

	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => ScopeOperatorOwnerEntity)
	public owner!: ScopeOperatorOwnerEntity;

	@Column({ transformer: CENTS, type: "int" })
	@describeInteger("price")
	public price!: number;
}

@Injectable()
@ApiService({ entity: ScopeOperatorItemEntity })
class ScopeOperatorItemService extends ApiServiceBase<ScopeOperatorItemEntity> {
	@InjectRepository(ScopeOperatorItemEntity)
	public readonly repository!: Repository<ScopeOperatorItemEntity>;
}

@Injectable()
@ApiService({ entity: ScopeOperatorItemEntity, functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } } })
class ScopeOperatorPatchService extends ApiServiceBase<ScopeOperatorItemEntity> {
	@InjectRepository(ScopeOperatorItemEntity)
	public readonly repository!: Repository<ScopeOperatorItemEntity>;
}

let scope: () => object = (): object => ({ price: In([2]) });

@ApiAuthorizationPolicy({ entity: ScopeOperatorItemEntity })
@Injectable()
class ScopeOperatorItemPolicy extends ApiAuthorizationPolicyBase<ScopeOperatorItemEntity> {
	public onBeforeDelete() {
		return this.allow({ scope: () => ({ where: scope() as never }) });
	}

	public onBeforeGet() {
		return this.allow({ scope: () => ({ where: scope() as never }) });
	}

	public onBeforePartialUpdate() {
		return this.allow({ scope: () => ({ where: scope() as never }) });
	}

	public onBeforeUpdate() {
		return this.allow({ scope: () => ({ where: scope() as never }) });
	}
}

@Injectable()
class ScopeOperatorGuard {
	public canActivate(context: ExecutionContext): boolean {
		context.switchToHttp().getRequest<{ user?: unknown }>().user = { id: "user-1" };

		return true;
	}
}

const secured = { security: { authentication: { guard: ScopeOperatorGuard, type: EApiAuthenticationType.USER } }, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } };
const off = { generation: { isEnabled: false } };
const optionsOf = (path: string, rowPath?: object): never => ({ authorization: { defaultMode: EApiAuthorizationMode.HOOKS, policyNamespace: path }, entity: ScopeOperatorItemEntity, name: path, path, ...(rowPath && { rowPath }), routes: { [EApiRouteType.CREATE]: off, [EApiRouteType.DELETE]: secured, [EApiRouteType.GET]: { security: secured.security }, [EApiRouteType.GET_LIST]: off, [EApiRouteType.PARTIAL_UPDATE]: secured, [EApiRouteType.UPDATE]: secured } }) as never;

@ApiControllerSecurable()
@ApiController<ScopeOperatorItemEntity>(optionsOf("scope-operator-whole"))
class ScopeOperatorWholeController {
	@Inject(ScopeOperatorItemService)
	public readonly service!: ScopeOperatorItemService;
}

// Its path names one key column of two, so the route reads the key of the row under the scope before it reads or writes the row.
@ApiControllerSecurable()
@ApiController<ScopeOperatorItemEntity>(optionsOf("scope-operator-reduced", { fields: ["id"] }))
class ScopeOperatorReducedController {
	@Inject(ScopeOperatorItemService)
	public readonly service!: ScopeOperatorItemService;
}

@Module({
	controllers: [ScopeOperatorReducedController, ScopeOperatorWholeController],
	imports: [TypeOrmModule.forRoot({ database: ":memory:", entities: [ScopeOperatorItemEntity, ScopeOperatorOwnerEntity], synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([ScopeOperatorItemEntity, ScopeOperatorOwnerEntity]), ApiAuthorizationModule.forRoot({ principalResolver: { resolve: (user: unknown) => AuthorizationResolveDefaultPrincipal(user as never) } } as never), ApiSubscriberModule],
	providers: [ScopeOperatorGuard, ScopeOperatorItemPolicy, ScopeOperatorItemService, ScopeOperatorPatchService],
})
class ScopeOperatorAppModule {}

describe("A scope on a transformed column holds for every statement of a request (E2E)", () => {
	let app: INestApplication;
	let fastify: { inject: (options: { method: string; payload?: unknown; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
	let repository: Repository<ScopeOperatorItemEntity>;

	const names = async (): Promise<Record<number, string>> => Object.fromEntries((await repository.find()).map(({ id, name }: ScopeOperatorItemEntity): [number, string] => [id, name]));

	beforeAll(async () => {
		app = (await Test.createTestingModule({ imports: [ScopeOperatorAppModule] }).compile()).createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance() as typeof fastify;
		repository = app.get(ScopeOperatorItemService).repository;
	});

	beforeEach(async () => {
		scope = (): object => ({ price: In([2]) });
		await repository.clear();
		await repository.manager.save(ScopeOperatorOwnerEntity, [{ id: 1 }, { id: 2 }]);
		await repository.save([
			{ id: 1, name: "inside", owner: { id: 1 }, part: 7, price: 2 },
			{ id: 2, name: "outside", owner: { id: 1 }, part: 7, price: 200 },
		]);
	});

	afterAll(async () => {
		await app?.close();
	});

	describe.each([
		["a path of the whole key", (id: number): string => `/scope-operator-whole/${String(id)}/7`],
		["a path of a part of the key", (id: number): string => `/scope-operator-reduced/${String(id)}`],
	])("%s", (_name: string, urlOf: (id: number) => string) => {
		it.each<[string, () => object]>([
			["In", (): object => ({ price: In([2]) })],
			["MoreThan below the row outside", (): object => [{ price: In([2]) }, { part: MoreThan(100) }]],
		])("reads, changes and deletes only the row inside a scope of %s", async (_operator: string, createScope: () => object) => {
			scope = createScope;

			const statuses: Record<string, number> = {};

			for (const [method, payload] of [["GET"], ["PATCH", { name: "taken" }], ["PUT", { name: "taken", price: 1 }], ["DELETE"]] as Array<[string, object?]>) {
				statuses[method] = (await fastify.inject({ method, payload, url: urlOf(2) })).statusCode;
			}

			expect(statuses).toEqual({ DELETE: HttpStatus.NOT_FOUND, GET: HttpStatus.NOT_FOUND, PATCH: HttpStatus.NOT_FOUND, PUT: HttpStatus.NOT_FOUND });
			expect(await names()).toEqual({ 1: "inside", 2: "outside" });

			expect((await fastify.inject({ method: "GET", url: urlOf(1) })).json()).toMatchObject({ id: 1, name: "inside", price: 2 });
			expect((await fastify.inject({ method: "PATCH", payload: { name: "changed" }, url: urlOf(1) })).statusCode).toBe(HttpStatus.OK);
			expect(await names()).toEqual({ 1: "changed", 2: "outside" });

			expect((await fastify.inject({ method: "DELETE", url: urlOf(1) })).statusCode).toBe(HttpStatus.NO_CONTENT);
			expect(await names()).toEqual({ 2: "outside" });
		});
	});

	it("changes the row a PATCH with a condition on a relation names, and no other", async () => {
		const service: ScopeOperatorPatchService = app.get(ScopeOperatorPatchService);
		const criteria = { id: 1, owner: { id: In([1]) }, part: 7, price: In([2]) };

		await service.update(criteria as never, { name: "patched" });
		expect(await names()).toEqual({ 1: "patched", 2: "outside" });

		await service.update(criteria as never, { name: "patched again" });
		expect(await names()).toEqual({ 1: "patched again", 2: "outside" });

		await expect(service.update({ ...criteria, id: 2 } as never, { name: "taken" })).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
		expect(await names()).toEqual({ 1: "patched again", 2: "outside" });
	});
});
