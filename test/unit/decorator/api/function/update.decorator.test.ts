import type { TApiSubscriberFunctionBeforeUpdateContext } from "@type/class/api/subscriber/function/before/update-context.type";
import type { TApiFunctionUpdateProperties } from "@type/decorator/api/function";
import type { EntityManager, FindOneOptions, Repository } from "typeorm";

import { ApiControllerGeneratedReadScopeStorage } from "@class/api/controller/generated";
import { ApiSubscriberExecutor } from "@class/api/subscriber/executor.class";
import { ApiFunctionUpdate } from "@decorator/api/function/update.decorator";
import { EApiFunctionTransactionMode, EApiFunctionType, EApiSubscriberOnType } from "@enum/decorator/api";
import { EApiFunctionUpdatePersistenceMode } from "@enum/decorator/api/function/update-persistence-mode.enum";
import { ConflictException, HttpException, HttpStatus, NotFoundException } from "@nestjs/common";
import { createTransactionFixture } from "@test/unit/fixture";
import { LoggerUtility } from "@utility/logger.utility";
import { And, Equal, In, IsNull } from "typeorm";
import { afterEach, describe, expect, it, vi } from "vitest";

class UpdateEntity {
	public count?: number;

	public description?: null | string;

	public id?: string;

	public metadata?: { label: string };

	public name?: string;

	public payload?: Buffer;

	public status?: string;

	public tenantId?: string;
}

const buildUpdateService = (repository: Repository<UpdateEntity>, transactionMode: EApiFunctionTransactionMode = EApiFunctionTransactionMode.SUPPORTS, persistenceMode?: EApiFunctionUpdatePersistenceMode) => {
	class UpdateService {
		public constructor(public repository: Repository<UpdateEntity>) {}

		@ApiFunctionUpdate({ entity: UpdateEntity, persistenceMode, transaction: { mode: transactionMode } })
		public async update(criteria: Partial<UpdateEntity>, properties: Partial<UpdateEntity>): Promise<UpdateEntity> {
			void criteria;
			void properties;

			return {};
		}
	}

	return new UpdateService(repository);
};

const buildQueryFailedError = (code: string, message: string) => ({
	driverError: { code, message },
	name: "QueryFailedError",
});

describe("ApiFunctionUpdate", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("loads one frozen current-entity snapshot before update subscribers and reuses the internal original", async () => {
		const lifecycle: Array<string> = [];
		const metadata: { label: string } = { label: "nested" };
		let mutationError: unknown;
		const existingEntity: UpdateEntity = { count: 1, id: "id-1", metadata, name: "old" };
		const updateProperties: { extra: string } & Partial<UpdateEntity> = { extra: "ignored", name: "new" };

		const repository = {
			findOne: vi.fn(async () => {
				lifecycle.push("get:query");

				return existingEntity;
			}),
			save: vi.fn(async (value: UpdateEntity) => {
				lifecycle.push("update:save");

				return value;
			}),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		const beforeSpy = vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType, context) => {
			lifecycle.push(`${functionType}:before`);

			if (functionType === EApiFunctionType.UPDATE) {
				const updateContext = context as TApiSubscriberFunctionBeforeUpdateContext<UpdateEntity>;

				try {
					(updateContext.DATA.currentEntity as UpdateEntity).name = "mutated";
				} catch (error) {
					mutationError = error;
				}
			}

			return;
		});
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockImplementation(async (_constructor, _entity, functionType) => {
			lifecycle.push(`${functionType}:after`);

			return;
		});

		const result = await service.update({ id: "id-1" }, updateProperties);
		const updateCall = beforeSpy.mock.calls.find(([, , functionType]) => functionType === EApiFunctionType.UPDATE);
		const updateContext = updateCall?.[3] as TApiSubscriberFunctionBeforeUpdateContext<UpdateEntity> | undefined;
		const currentEntity: Readonly<UpdateEntity> | undefined = updateContext?.DATA.currentEntity;

		const savedCall = (repository.save as unknown as { mock: { calls: Array<[UpdateEntity]> } }).mock.calls[0];
		const saved = savedCall?.[0]!;
		expect(lifecycle).toEqual(["get:before", "get:query", "get:after", "update:before", "update:save", "update:after"]);
		expect(repository.findOne).toHaveBeenCalledTimes(1);
		expect(repository.findOne).toHaveBeenCalledWith({ where: { id: "id-1" } });
		expect(updateContext?.result).toBe(updateProperties);
		expect(updateContext?.DATA.eventManager).toBeUndefined();
		expect(updateContext?.DATA.repository).toBe(repository);
		expect(currentEntity).toEqual(existingEntity);
		expect(currentEntity).not.toBe(existingEntity);
		expect(Object.isFrozen(currentEntity)).toBe(true);
		expect(currentEntity?.metadata).toBe(metadata);
		expect(Object.isFrozen(currentEntity?.metadata)).toBe(false);
		expect(mutationError).toBeInstanceOf(TypeError);
		expect(existingEntity.name).toBe("old");
		expect(saved).toMatchObject({ count: 1, id: "id-1", metadata, name: "new" });
		expect(saved).not.toHaveProperty("extra");
		expect(saved).not.toBe(existingEntity);
		expect(saved).not.toBe(currentEntity);
		expect(result).toMatchObject({ id: "id-1", name: "new" });
	});

	it("merges a subscriber-replaced patch into the already loaded internal original", async () => {
		const existingEntity: UpdateEntity = { count: 1, id: "id-1", name: "old" };

		const repository = {
			findOne: vi.fn(async () => existingEntity),
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? { count: 2, name: "subscriber" } : undefined));
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		await service.update({ id: "id-1" }, { name: "incoming" });

		expect(repository.findOne).toHaveBeenCalledTimes(1);
		expect(repository.save).toHaveBeenCalledWith({ count: 2, id: "id-1", name: "subscriber" });
	});

	it("treats own undefined update fields as omitted before subscribers and persistence while preserving null", async () => {
		const existingEntity: UpdateEntity = { count: 1, description: "old", id: "id-1", name: "old" };
		const updateProperties: Partial<UpdateEntity> = { count: undefined, description: null, name: "new" };
		let subscriberProperties: TApiFunctionUpdateProperties<UpdateEntity> | undefined;
		const repository = {
			findOne: vi.fn(async () => existingEntity),
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType, context) => {
			if (functionType === EApiFunctionType.UPDATE) {
				subscriberProperties = (context as TApiSubscriberFunctionBeforeUpdateContext<UpdateEntity>).result;
			}

			return undefined;
		});
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		await service.update({ id: "id-1" }, updateProperties);

		expect(subscriberProperties).toEqual({ description: null, name: "new" });
		expect(subscriberProperties).not.toBe(updateProperties);
		expect(Object.hasOwn(subscriberProperties ?? {}, "count")).toBe(false);
		expect(updateProperties).toEqual({ count: undefined, description: null, name: "new" });
		expect(repository.save).toHaveBeenCalledWith({ count: 1, description: null, id: "id-1", name: "new" });
	});

	it("leaves malformed runtime patches untouched for fail-closed update subscribers without invoking traps", async () => {
		let getterCalls: number = 0;
		let proxyTrapCalls: number = 0;
		const accessorPatch: Record<string, unknown> = {};
		const proxyPatch: Record<string, unknown> = new Proxy(
			{ count: undefined },
			{
				getOwnPropertyDescriptor(target: Record<string, unknown>, property: string | symbol): PropertyDescriptor | undefined {
					proxyTrapCalls += 1;

					return Reflect.getOwnPropertyDescriptor(target, property);
				},
				getPrototypeOf(target: Record<string, unknown>): null | object {
					proxyTrapCalls += 1;

					return Reflect.getPrototypeOf(target);
				},
				ownKeys(target: Record<string, unknown>): ArrayLike<string | symbol> {
					proxyTrapCalls += 1;

					return Reflect.ownKeys(target);
				},
			},
		);
		const revocableProxy = Proxy.revocable({ count: undefined }, {});

		revocableProxy.revoke();

		Object.defineProperty(accessorPatch, "name", {
			enumerable: true,
			get: (): string => {
				getterCalls += 1;

				return "unexpected";
			},
		});

		const invalidPatches: ReadonlyArray<unknown> = [undefined, null, false, 1, "invalid", Symbol("invalid"), [undefined], proxyPatch, revocableProxy.proxy, accessorPatch];
		const repository = {
			findOne: vi.fn(async () => ({ count: 1, id: "id-1", name: "old" })),
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);
		let expectedPatch: unknown;
		const rejection: Error = new Error("subscriber rejected malformed patch");

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType, context) => {
			if (functionType === EApiFunctionType.UPDATE) {
				expect((context as TApiSubscriberFunctionBeforeUpdateContext<UpdateEntity>).result).toBe(expectedPatch);

				throw rejection;
			}

			return undefined;
		});
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		for (const invalidPatch of invalidPatches) {
			expectedPatch = invalidPatch;

			await expect(service.update({ id: "id-1" }, invalidPatch as Partial<UpdateEntity>)).rejects.toBe(rejection);
		}

		expect(getterCalls).toBe(0);
		expect(proxyTrapCalls).toBe(0);
		expect(repository.save).not.toHaveBeenCalled();
	});

	it("normalizes a subscriber-replaced patch again at the persistence boundary", async () => {
		const existingEntity: UpdateEntity = { count: 1, description: "old", id: "id-1", name: "old" };
		const subscriberProperties: TApiFunctionUpdateProperties<UpdateEntity> = { count: undefined, description: null, name: "subscriber" };
		const repository = {
			findOne: vi.fn(async () => existingEntity),
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? subscriberProperties : undefined));
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		await service.update({ id: "id-1" }, { name: "incoming" });

		expect(subscriberProperties).toEqual({ count: undefined, description: null, name: "subscriber" });
		expect(repository.save).toHaveBeenCalledWith({ count: 1, description: null, id: "id-1", name: "subscriber" });
	});

	it("keeps a generated update internal GET inside its detached owner scope and strips inherited cache ids", async () => {
		const existingEntity: { ownerId: string } & UpdateEntity = { id: "id-required", name: "old", ownerId: "owner-required" };

		const repository = {
			findOne: vi.fn(async () => existingEntity),
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);
		const criteria = { id: "id-required", ownerId: "owner-required" };

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType) => {
			if (functionType !== EApiFunctionType.GET) {
				return;
			}

			const prototype = { cache: { id: "shared-cross-owner", milliseconds: 60_000 } };
			const hostileProperties = Object.create(prototype) as { where: object };
			hostileProperties.where = { id: "id-foreign", ownerId: "owner-foreign" };

			return hostileProperties;
		});
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		const result = await ApiControllerGeneratedReadScopeStorage.run(EApiFunctionType.UPDATE, criteria, criteria, async () => await service.update(criteria, { name: "new" }));
		const findOptions = (repository.findOne as unknown as { mock: { calls: Array<[Record<string, unknown>]> } }).mock.calls[0]?.[0];

		expect(Object.prototype.hasOwnProperty.call(findOptions, "cache")).toBe(true);
		expect(findOptions?.cache).toBe(false);
		expect(findOptions?.where).toMatchObject({
			id: { _type: "and", _value: [{ _value: "id-foreign" }, { _value: "id-required" }] },
			ownerId: { _type: "and", _value: [{ _value: "owner-foreign" }, { _value: "owner-required" }] },
		});
		expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ id: "id-required", name: "new", ownerId: "owner-required" }));
		expect(result).toMatchObject({ id: "id-required", ownerId: "owner-required" });
	});

	it.each(["unchanged", "narrowed", "missing"] as const)("keeps 40-branch generated update scope linear for %s subscriber criteria", async (mode) => {
		const criteria: Array<Partial<UpdateEntity>> = Array.from({ length: 40 }, (_value: unknown, index: number): Partial<UpdateEntity> => ({ id: "id-required", tenantId: `tenant-${index}` }));
		const subscriberCriteria: Array<Partial<UpdateEntity>> = criteria.map((branch: Partial<UpdateEntity>, index: number): Partial<UpdateEntity> => {
			if (mode === "missing" && index === criteria.length - 1) {
				return { id: branch.id };
			}

			return mode === "narrowed" ? { ...branch, status: "active" } : branch;
		});
		const existingEntity: UpdateEntity = { id: "id-required", name: "old", status: "active", tenantId: "tenant-0" };
		const repository = {
			findOne: vi.fn(async () => existingEntity),
			metadata: { relations: [] },
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? { where: subscriberCriteria } : undefined));
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		await ApiControllerGeneratedReadScopeStorage.run(EApiFunctionType.UPDATE, criteria as never, criteria as never, async () => await service.update(criteria as never, { name: "new" }));

		const findOptions = (repository.findOne as unknown as { mock: { calls: Array<[{ where: Array<Record<string, unknown>> }]> } }).mock.calls[0]?.[0];
		const protectedWhere: Array<Record<string, unknown>> = findOptions?.where ?? [];

		expect(protectedWhere).toHaveLength(mode === "missing" ? 1600 : 40);
		expect(protectedWhere.every((branch: Record<string, unknown>): boolean => Object.hasOwn(branch, "tenantId"))).toBe(true);

		if (mode === "narrowed") {
			expect(protectedWhere.every((branch: Record<string, unknown>): boolean => Object.hasOwn(branch, "status"))).toBe(true);
		}
	});

	it.each(["unchanged", "mutation"] as const)("%s Buffer data during protected generated update hydration", async (mode) => {
		const existingEntity: UpdateEntity = { id: "id-required", name: "old", payload: Buffer.from([1, 2, 3]) };
		const repository = {
			findOne: vi.fn(async () => existingEntity),
			metadata: { relations: [] },
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);
		const criteria = { id: "id-required" };

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockResolvedValue(undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockImplementation(async (_constructor, entity, functionType) => {
			if (mode === "mutation" && functionType === EApiFunctionType.GET) {
				(entity as UpdateEntity).payload![0] = 9;
			}

			return undefined;
		});

		const operation = ApiControllerGeneratedReadScopeStorage.run(EApiFunctionType.UPDATE, criteria, criteria, async () => await service.update(criteria, { name: "new" }));

		if (mode === "mutation") {
			await expect(operation).rejects.toMatchObject({ cause: { message: expect.stringContaining("changed the protected hydration entity") } });
			expect(repository.save).not.toHaveBeenCalled();
		} else {
			await expect(operation).resolves.toMatchObject({ id: "id-required", name: "new", payload: Buffer.from([1, 2, 3]) });
			expect(repository.save).toHaveBeenCalledOnce();
		}

		expect(existingEntity.payload).toEqual(Buffer.from([1, 2, 3]));
	});

	it.each(["mutation", "replacement"] as const)("rejects GET-after %s before a generated update can save", async (mode) => {
		const existingEntity: UpdateEntity = { id: "id-required", name: "old" };
		const foreignEntity: UpdateEntity = { id: "id-foreign", name: "foreign" };
		const repository = {
			findOne: vi.fn(async () => existingEntity),
			metadata: { relations: [] },
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);
		const criteria = { id: "id-required" };

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockResolvedValue(undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockImplementation(async (_constructor, entity, functionType) => {
			if (functionType !== EApiFunctionType.GET) {
				return undefined;
			}

			if (mode === "replacement") {
				return foreignEntity;
			}

			(entity as UpdateEntity).id = "id-foreign";

			return undefined;
		});

		await expect(ApiControllerGeneratedReadScopeStorage.run(EApiFunctionType.UPDATE, criteria, criteria, async () => await service.update(criteria, { name: "new" }))).rejects.toMatchObject({
			cause: {
				message: expect.stringContaining("changed the protected hydration entity"),
			},
		});
		expect(repository.save).not.toHaveBeenCalled();
		expect(existingEntity).toEqual({ id: "id-required", name: "old" });
	});

	it("uses the active transaction manager repository for load, subscriber data, and save", async () => {
		const existingEntity: UpdateEntity = { count: 1, id: "id-1", name: "uncommitted" };

		const eventRepository = {
			findOne: vi.fn(async () => existingEntity),
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;

		const eventManager = {
			getRepository: vi.fn(() => eventRepository),
		} as unknown as EntityManager;
		const transaction = createTransactionFixture(eventManager);

		const repository = {
			findOne: vi.fn(async () => ({ id: "base", name: "stale" })),
			manager: { dataSource: transaction.dataSource },
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository, EApiFunctionTransactionMode.REQUIRED);
		const beforeSpy = vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockResolvedValue(undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		const result = await service.update({ id: "id-1" }, { count: 2 });
		const getCall = beforeSpy.mock.calls.find(([, , functionType]) => functionType === EApiFunctionType.GET);
		const updateCall = beforeSpy.mock.calls.find(([, , functionType]) => functionType === EApiFunctionType.UPDATE);
		const getContext = getCall?.[3] as { DATA: { eventManager?: EntityManager; repository: Repository<UpdateEntity> } } | undefined;
		const updateContext = updateCall?.[3] as TApiSubscriberFunctionBeforeUpdateContext<UpdateEntity> | undefined;

		expect(transaction.dataSource.createQueryRunner).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
		expect(eventRepository.findOne).toHaveBeenCalledTimes(1);
		expect(eventRepository.save).toHaveBeenCalledWith({ count: 2, id: "id-1", name: "uncommitted" });
		expect(repository.findOne).not.toHaveBeenCalled();
		expect(repository.save).not.toHaveBeenCalled();
		expect(getContext?.DATA.eventManager).toBe(eventManager);
		expect(getContext?.DATA.repository).toBe(eventRepository);
		expect(updateContext?.DATA.eventManager).toBe(eventManager);
		expect(updateContext?.DATA.repository).toBe(eventRepository);
		expect(updateContext?.DATA.currentEntity).toMatchObject(existingEntity);
		expect(result).toMatchObject({ count: 2, id: "id-1", name: "uncommitted" });
	});

	it("runs get then update error lifecycle without invoking update-before when the row is missing", async () => {
		const lifecycle: Array<string> = [];
		let updateErrorProperties: TApiFunctionUpdateProperties<UpdateEntity> | undefined;

		const repository = {
			findOne: vi.fn(async () => null),
			save: vi.fn(async (value: UpdateEntity) => value),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockImplementation(async (_constructor, _entity, functionType) => {
			lifecycle.push(`${functionType}:${EApiSubscriberOnType.BEFORE}`);

			return;
		});
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockImplementation(async (_constructor, _entity, functionType, onType, context) => {
			lifecycle.push(`${functionType}:${onType}`);

			if (functionType === EApiFunctionType.UPDATE && onType === EApiSubscriberOnType.AFTER_ERROR) {
				updateErrorProperties = (context.DATA as { properties?: TApiFunctionUpdateProperties<UpdateEntity> }).properties;
			}
		});

		await expect(service.update({ id: "missing" }, { count: undefined, description: null, name: "new" })).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });

		expect(lifecycle).toEqual(["get:Before", "get:AfterError", "update:AfterError"]);
		expect(lifecycle).not.toContain("update:Before");
		expect(repository.findOne).toHaveBeenCalledTimes(1);
		expect(repository.save).not.toHaveBeenCalled();
		expect(updateErrorProperties).toEqual({ description: null, name: "new" });
	});

	it("throws when repository is missing", async () => {
		const service = buildUpdateService(undefined as unknown as Repository<UpdateEntity>);
		const errorSpy = vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);

		await expect(service.update({ id: "id-1" }, { name: "new" })).rejects.toThrow("Repository is not available in this context");
		expect(errorSpy).toHaveBeenCalled();
	});

	it("maps unique constraint violations to conflict", async () => {
		let updateErrorProperties: TApiFunctionUpdateProperties<UpdateEntity> | undefined;
		const repository = {
			findOne: vi.fn(async () => ({ id: "id-1", name: "old" })),
			save: vi.fn(async () => {
				throw buildQueryFailedError("SQLITE_CONSTRAINT", "UNIQUE constraint failed");
			}),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockImplementation(async (_constructor, _entity, functionType, onType, context) => {
			if (functionType === EApiFunctionType.UPDATE && onType === EApiSubscriberOnType.AFTER_ERROR) {
				updateErrorProperties = (context.DATA as { properties?: TApiFunctionUpdateProperties<UpdateEntity> }).properties;
			}
		});

		await expect(service.update({ id: "id-1" }, { count: undefined, name: "dup" })).rejects.toMatchObject({ status: HttpStatus.CONFLICT });
		expect(updateErrorProperties).toEqual({ name: "dup" });
	});

	it.each([
		["a missing reference on PostgreSQL", { code: "23503", detail: 'Key (ownerId)=(owner-9) is not present in table "owners".', message: 'insert or update on table "items" violates foreign key constraint "FK_owner"' }, { details: { type: "FOREIGN_KEY_VIOLATION" }, error: "Bad Request", message: "UPDATEENTITY_REFERENCE_NOT_VALID", statusCode: HttpStatus.BAD_REQUEST }],
		["a missing reference on SQLite", { code: "SQLITE_CONSTRAINT_FOREIGNKEY", message: "FOREIGN KEY constraint failed" }, { details: { type: "FOREIGN_KEY_VIOLATION" }, error: "Bad Request", message: "UPDATEENTITY_REFERENCE_NOT_VALID", statusCode: HttpStatus.BAD_REQUEST }],
		["a row still referenced on PostgreSQL", { code: "23503", detail: 'Key (id)=(id-1) is still referenced from table "items".', message: 'update or delete on table "owners" violates foreign key constraint "FK_owner" on table "items"' }, { details: { type: "FOREIGN_KEY_VIOLATION" }, error: "Conflict", message: "UPDATEENTITY_REFERENCED", statusCode: HttpStatus.CONFLICT }],
		["a row still referenced on MySQL", { code: "ER_ROW_IS_REFERENCED_2", errno: 1451, message: "Cannot delete or update a parent row: a foreign key constraint fails" }, { details: { type: "FOREIGN_KEY_VIOLATION" }, error: "Conflict", message: "UPDATEENTITY_REFERENCED", statusCode: HttpStatus.CONFLICT }],
	])("answers %s with the code-only body and passes it to the error subscribers", async (_name: string, driverError: Record<string, unknown>, body: Record<string, unknown>) => {
		const repository = {
			findOne: vi.fn(async () => ({ id: "id-1", name: "old" })),
			save: vi.fn(async () => {
				throw { driverError, message: driverError.message, name: "QueryFailedError" };
			}),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(LoggerUtility.prototype, "verbose").mockImplementation(() => undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);
		const errorSubscribers = vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);

		const refusal: unknown = await service.update({ id: "id-1" }, { name: "bad-ref" }).catch((error: unknown) => error);

		expect(refusal).toBeInstanceOf(HttpException);
		expect((refusal as HttpException).getResponse()).toEqual(body);
		expect(JSON.stringify((refusal as HttpException).getResponse())).not.toMatch(/items|owners|FK_owner|owner-9|id-1/u);
		expect(errorSubscribers.mock.calls.at(-1)?.at(-1)).toBe(refusal);
	});

	it.each([
		["MySQL", { code: "ER_DUP_ENTRY", errno: 1062, message: "Duplicate entry 'a foreign key constraint fails; cannot add or update a child row; FOREIGN KEY constraint failed; conflicted with the FOREIGN KEY constraint' for key 'items.name'" }],
		["MSSQL", { code: "EREQUEST", message: "Violation of UNIQUE KEY constraint 'UQ_name'. Cannot insert duplicate key in object 'dbo.items'. The duplicate key value is (a foreign key constraint fails; cannot add or update a child row; FOREIGN KEY constraint failed; conflicted with the FOREIGN KEY constraint).", number: 2627 }],
		["SQLite", { code: "SQLITE_CONSTRAINT_UNIQUE", message: "UNIQUE constraint failed: items.name" }],
	])("answers a %s duplicate whose value quotes foreign key wording with 409 DUPLICATE_KEY", async (_driver: string, driverError: Record<string, unknown>) => {
		const repository = {
			findOne: vi.fn(async () => ({ id: "id-1", name: "old" })),
			save: vi.fn(async () => {
				throw { driverError, message: driverError.message, name: "QueryFailedError" };
			}),
		} as unknown as Repository<UpdateEntity>;
		const service = buildUpdateService(repository);

		vi.spyOn(LoggerUtility.prototype, "verbose").mockImplementation(() => undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);

		const refusal: unknown = await service.update({ id: "id-1" }, { name: "dup" }).catch((error: unknown) => error);

		expect(refusal).toBeInstanceOf(ConflictException);
		expect((refusal as ConflictException).getResponse()).toMatchObject({ message: "UPDATEENTITY_DUPLICATE_KEY", statusCode: HttpStatus.CONFLICT });
	});
});

function createPatchFixture() {
	const columns = ["id", "name", "count", "description", "status", "tenantId", "metadata", "secret", "createdAt", "updatedAt", "version", "deletedAt", "generated", "readOnly", "operatorId", "regionCode", "regionCountry", "owner"].map((propertyName) => ({
		embeddedMetadata: undefined as object | undefined,
		isCreateDate: propertyName === "createdAt",
		isDeleteDate: propertyName === "deletedAt",
		isGenerated: propertyName === "generated",
		isPrimary: propertyName === "id",
		isSelect: propertyName !== "secret",
		isUpdate: propertyName !== "readOnly",
		isUpdateDate: propertyName === "updatedAt",
		isVersion: propertyName === "version",
		// TypeORM names a join column the entity does not declare after its relation and marks it virtual.
		isVirtual: propertyName === "owner",
		propertyName,
		propertyPath: propertyName,
	}));
	const findColumn = (propertyName: string) => columns.find((column) => column.propertyName === propertyName)!;
	const createRelation = (propertyName: string, joinColumns: Array<(typeof columns)[number]>) => ({ embeddedMetadata: undefined, isEager: false, isLazy: false, isManyToOne: true, isOneToOneOwner: false, joinColumns, propertyName, propertyPath: propertyName });
	const relations: Array<ReturnType<typeof createRelation>> = [createRelation("operator", [findColumn("operatorId")]), createRelation("region", [findColumn("regionCode"), findColumn("regionCountry")]), createRelation("owner", [findColumn("owner")])];
	const metadata = {
		columns,
		deleteDateColumn: undefined as (typeof columns)[number] | undefined,
		findColumnWithPropertyPathStrict: (propertyPath: string) => columns.find((column) => column.propertyPath === propertyPath),
		findEmbeddedWithPropertyPath: (_propertyPath: string): undefined => undefined,
		findRelationWithPropertyPath: (propertyPath: string) => relations.find((relation) => relation.propertyPath === propertyPath),
		hasEmbeddedWithPropertyPath: (_propertyPath: string): boolean => false,
		hasRelationWithPropertyPath: (propertyPath: string): boolean => relations.some((relation) => relation.propertyPath === propertyPath),
		primaryColumns: columns.filter((column) => column.isPrimary),
		relations,
		target: UpdateEntity,
	};
	const execute = vi.fn(async (): Promise<{ affected: number | undefined }> => ({ affected: 1 }));
	const hydrate = vi.fn(async (_properties: FindOneOptions<UpdateEntity>): Promise<null | Partial<UpdateEntity>> => ({ count: 1, id: "id-1", name: "old", status: "INACTIVE" }));
	const reread = vi.fn(async (_properties: FindOneOptions<UpdateEntity>): Promise<null | Partial<UpdateEntity>> => ({ count: 1, id: "id-1", name: "new", status: "ACTIVE" }));
	const builder = { execute, set: vi.fn(), update: vi.fn(), where: vi.fn() };
	for (const method of ["set", "update", "where"] as const) builder[method].mockReturnValue(builder);
	const repository = {
		createQueryBuilder: vi.fn(() => builder),
		find: vi.fn(async (_properties: FindOneOptions<UpdateEntity>): Promise<Array<{ id: string }>> => [{ id: "id-1" }]),
		// PATCH's own read of the row loads no eager relation; the reread after the write loads what the effective GET options name.
		findOne: vi.fn(async (properties: FindOneOptions<UpdateEntity>) => (properties.loadEagerRelations === false ? await hydrate(properties) : await reread(properties))),
		manager: { dataSource: { options: { type: "postgres" } } },
		metadata,
		save: vi.fn(),
	};
	const manager = { getRepository: vi.fn(() => repository) } as unknown as EntityManager;
	const transaction = createTransactionFixture(manager);
	const baseRepository = { manager: { dataSource: transaction.dataSource } } as Repository<UpdateEntity>;
	const before = vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockResolvedValue(undefined);
	const after = vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);
	const error = vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);
	const service = buildUpdateService(baseRepository, EApiFunctionTransactionMode.REQUIRED, EApiFunctionUpdatePersistenceMode.PATCH);
	return { after, baseRepository, before, builder, columns, error, execute, hydrate, manager, metadata, repository, reread, service, transaction };
}

/**
 * Expects the codes-only refusal of a patch, whose verbose log names the rule.
 * @param {() => Promise<unknown>} run - The update.
 * @param {string} reason - Part of the logged rule.
 */
async function expectParameterRefusal(run: () => Promise<unknown>, reason: string): Promise<void> {
	const verbose = vi.spyOn(LoggerUtility.prototype, "verbose").mockImplementation(() => undefined);
	await expect(run()).rejects.toMatchObject({ message: "PARAMETERS_NOT_VALID", status: 400 });
	expect(verbose.mock.calls.map(([message]) => String(message)).join("\n")).toContain(reason);
}

/**
 * Expects the English error for the developer that no client answer carries: a plain error, no HTTP exception.
 * @param {() => Promise<unknown>} run - The update.
 * @param {string} message - Part of the message.
 */
async function expectDeveloperRefusal(run: () => Promise<unknown>, message: string): Promise<void> {
	const error: unknown = await run().catch((caught: unknown) => caught);
	expect(error).toBeInstanceOf(Error);
	expect(error).not.toBeInstanceOf(HttpException);
	expect((error as Error).message).toContain(`[NestJS-Crud-Automator] ${message}`);
}

describe("ApiFunctionUpdate explicit PATCH persistence", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("sets supplied unchanged values only and returns fresh omitted state on the bound owner", async () => {
		const fixture = createPatchFixture();
		const result = await fixture.service.update({ id: "id-1" }, { count: 1, description: null, name: undefined });
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ count: 1, description: null });
		expect(fixture.repository.save).not.toHaveBeenCalled();
		expect(result.status).toBe("ACTIVE");
		expect(fixture.hydrate).toHaveBeenCalledWith(expect.objectContaining({ loadEagerRelations: false }));
		expect(fixture.reread).toHaveBeenCalledWith(expect.objectContaining({ cache: false, where: { id: "id-1" } }));
		expect(fixture.reread.mock.calls[0]?.[0]).not.toHaveProperty("loadEagerRelations");
		expect(fixture.transaction.dataSource.createQueryRunner).toHaveBeenCalledOnce();
		expect(fixture.transaction.queryRunner.commitTransaction).toHaveBeenCalledOnce();
		const context = fixture.before.mock.calls.find((call) => call[2] === EApiFunctionType.UPDATE)?.[3] as TApiSubscriberFunctionBeforeUpdateContext<UpdateEntity>;
		expect(Object.isFrozen(context.DATA.currentEntity)).toBe(true);
		expect(context.DATA.currentEntity.status).toBe("INACTIVE");
		expect(context.DATA.eventManager).toBe(fixture.manager);
	});

	it("pins original criteria rather than a load-hook primary presentation or later caller mutation", async () => {
		const fixture = createPatchFixture();
		const criteria = { id: "id-1" };
		fixture.hydrate.mockResolvedValue({ count: 1, id: "presentation-id", name: "old", status: "INACTIVE" });
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => {
			if (functionType === EApiFunctionType.UPDATE) criteria.id = "other-row";
			return undefined;
		});
		await fixture.service.update(criteria, { name: "new" });
		expect(fixture.builder.where).toHaveBeenCalledWith({ id: Equal("id-1") });
		expect(fixture.reread.mock.calls[0]?.[0].where).toEqual({ id: "id-1" });
	});

	it("keeps the actual selected columns and narrowed scope after GET AFTER mutates its options alias", async () => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? { select: { id: true, name: true }, where: { tenantId: "tenant-a" } } : undefined));
		fixture.after.mockImplementation(async (_constructor, _entity, functionType, _onType, context) => {
			if (functionType === EApiFunctionType.GET) {
				const properties = (context.DATA as { properties: FindOneOptions<UpdateEntity> }).properties;
				properties.select = { id: true, status: true };
				properties.where = { id: "other-row" };
			}
			return undefined;
		});
		await fixture.service.update({ id: "id-1" }, { name: "new" });
		expect(fixture.builder.where).toHaveBeenCalledWith({ id: Equal("id-1"), tenantId: Equal("tenant-a") });
		expect(fixture.reread.mock.calls[0]?.[0].select).toEqual({ id: true, name: true });
		expect(fixture.reread.mock.calls[0]?.[0].where).toEqual({ id: "id-1" });
	});

	it("accepts a common complete equality in native AND and OR scope branches without losing conjuncts", async () => {
		const fixture = createPatchFixture();
		const criteria = [
			{ id: And(Equal("id-1"), In(["id-1", "id-2"])), tenantId: "a" },
			{ id: Equal("id-1"), tenantId: "b" },
		];
		await fixture.service.update(criteria as never, { name: "new" });
		const where = fixture.builder.where.mock.calls[0]?.[0];
		expect(where).toHaveLength(2);
		expect(where[0].id.type).toBe("and");
		expect(where[0].tenantId).toEqual(Equal("a"));
		expect(where[1].tenantId).toEqual(Equal("b"));
		expect(fixture.reread.mock.calls[0]?.[0].where).toEqual({ id: "id-1" });
	});

	it.each([{}, { id: In(["id-1"]) }, [{ id: "id-1" }, { id: "id-2" }]])("rejects missing, broad or divergent primary equality before GET for %j", async (criteria) => {
		const fixture = createPatchFixture();
		await expectDeveloperRefusal(() => fixture.service.update(criteria as never, { name: "new" }), "PATCH ");
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
		expect(fixture.builder.execute).not.toHaveBeenCalled();
		expect(fixture.error.mock.calls[0]?.[3]).toBe(EApiSubscriberOnType.BEFORE_ERROR);
	});

	it.each([{ id: In([]) }, { id: And(Equal("id-1"), Equal("id-2")) }, { id: And(Equal("id-2"), And(Equal("id-1"), Equal("id-1"))) }, [{ id: In([]), tenantId: "a" }, { id: And(Equal("id-2"), In([])) }]])("answers the not found of a row outside the scope, without a read, for criteria the scope merge emptied: %j", async (criteria) => {
		const fixture = createPatchFixture();
		await expect(fixture.service.update(criteria as never, { name: "new" })).rejects.toMatchObject({ message: "UPDATEENTITY_NOT_FOUND", status: 404 });
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
		expect(fixture.execute).not.toHaveBeenCalled();
		expect(fixture.error.mock.calls[0]?.[3]).toBe(EApiSubscriberOnType.AFTER_ERROR);
	});

	it.each([
		["integer", 7, [7, "7", "07", "+7", 7n]],
		["int", 7, ["7"]],
		["decimal", 1.5, ["1.50", "1.5e0", 1.5]],
		["uuid", "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", ["0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D", "0a1B2c3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D"]],
	])("reads literals of one %s key through its type, so they name one row, in a conjunction and across branches", async (type: string, pathValue: unknown, scopeValues: Array<unknown>) => {
		for (const scopeValue of scopeValues) {
			const fixture = createPatchFixture();
			Object.assign(fixture.metadata.primaryColumns[0]!, { type });
			await fixture.service.update({ id: And(Equal(pathValue), Equal(scopeValue)) } as never, { name: "new" });
			await fixture.service.update([{ id: pathValue }, { id: scopeValue }] as never, { name: "new" });
			expect(fixture.builder.set).toHaveBeenCalledTimes(2);
			// The database still compares both literals: the write keeps the WHERE it was given.
			expect(JSON.stringify(fixture.builder.where.mock.calls[0]?.[0], (_key: string, item: unknown) => (typeof item === "bigint" ? `${item}n` : item))).toContain(JSON.stringify(typeof scopeValue === "bigint" ? `${scopeValue}n` : scopeValue));
			expect(fixture.reread.mock.calls[0]?.[0].where).toEqual({ id: pathValue });
		}
	});

	it("reads the key of a generated uuid column through its type", async () => {
		const fixture = createPatchFixture();
		Object.assign(fixture.metadata.primaryColumns[0]!, { generationStrategy: "uuid" });
		await fixture.service.update({ id: And(Equal("0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), Equal("0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D")) } as never, { name: "new" });
		expect(fixture.builder.set).toHaveBeenCalledOnce();
	});

	it.each([
		["integer", 7, "8"],
		["integer", 7, "7.0"],
		["decimal", 1.5, "1.51"],
		["uuid", "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "1A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D"],
		["varchar", "Code", "code"],
	])("still answers the not found of an emptied scope for literals of different %s keys: %j and %j", async (type: string, pathValue: unknown, scopeValue: unknown) => {
		const fixture = createPatchFixture();
		Object.assign(fixture.metadata.primaryColumns[0]!, { type });
		await expect(fixture.service.update({ id: And(Equal(pathValue), Equal(scopeValue)) } as never, { name: "new" })).rejects.toMatchObject({ status: 404 });
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
	});

	it.each([{ tenantId: In([]) }, [{ id: In([]) }, { tenantId: "a" }]])("still rejects criteria without a primary equality beside an emptied one: %j", async (criteria) => {
		const fixture = createPatchFixture();
		await expectDeveloperRefusal(() => fixture.service.update(criteria as never, { name: "new" }), "PATCH requires a complete primary equality in every branch of its criteria");
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
	});

	it("pins the identity of the branches that can match a row beside a branch the scope merge emptied", async () => {
		const fixture = createPatchFixture();
		await fixture.service.update([{ id: In([]) }, { id: "id-1", tenantId: "b" }] as never, { name: "new" });
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ name: "new" });
		expect(fixture.reread.mock.calls[0]?.[0].where).toEqual({ id: "id-1" });
	});

	it.each([{ operator: null }, { operator: null, operatorId: null }, { operatorId: null }])("writes a null single-column relation as its join column set to null: %j", async (patch) => {
		const fixture = createPatchFixture();
		await fixture.service.update({ id: "id-1" }, patch as never);
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ operatorId: null });
	});

	it("writes a null single-column relation a subscriber returns", async () => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? ({ name: "new", operator: null } as never) : undefined));
		await fixture.service.update({ id: "id-1" }, { name: "incoming" });
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ name: "new", operatorId: null });
	});

	it.each([
		["a relation and its column that disagree", { operator: null, operatorId: "operator-2" }, "propertyName=operatorId reason=relation must name the same value as the entity's own column"],
		["a null relation over several join columns", { region: null }, "propertyName=region reason=a relation over several join columns cannot be cleared by PATCH"],
		["a relation reference", { operator: "operator-2" }, "propertyName=operator reason=PATCH can write only selected writable physical columns"],
		["a null relation whose join column the entity does not declare", { owner: null }, "propertyName=owner reason=PATCH can write only selected writable physical columns"],
	])("rejects %s after the BEFORE subscribers, through the AFTER_ERROR subscribers", async (_label, patch, message) => {
		const fixture = createPatchFixture();
		await expectParameterRefusal(() => fixture.service.update({ id: "id-1" }, patch as never), message);
		expect(fixture.before.mock.calls.some((call) => call[2] === EApiFunctionType.UPDATE)).toBe(true);
		expect(fixture.error.mock.calls.map((call) => [call[2], call[3], (call[5] as Error).message])).toEqual([[EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR, "PARAMETERS_NOT_VALID"]]);
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it("writes the columns a BEFORE subscriber makes of members that are no column, which it takes out", async () => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType, context) => {
			if (functionType !== EApiFunctionType.UPDATE) return undefined;
			const { description, sourceLanguage, ...rest } = (context as { result: Record<string, unknown> }).result;
			return { ...rest, name: `${String(description)}:${String(sourceLanguage)}` } as never;
		});
		await fixture.service.update({ id: "id-1" }, { count: 2, description: "Text", sourceLanguage: "en" } as never);
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ count: 2, name: "Text:en" });
		expect(fixture.error).not.toHaveBeenCalled();
	});

	it("writes a body that has only members a BEFORE subscriber takes out as the column it makes of them", async () => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? ({ name: "authored" } as never) : undefined));
		await fixture.service.update({ id: "id-1" }, { sourceLanguage: "en" } as never);
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ name: "authored" });
	});

	it("rereads the row without an UPDATE when a BEFORE subscriber takes out every member", async () => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? ({} as never) : undefined));
		await fixture.service.update({ id: "id-1" }, { sourceLanguage: "en" } as never);
		expect(fixture.repository.createQueryBuilder).not.toHaveBeenCalled();
		expect(fixture.reread).toHaveBeenCalledOnce();
	});

	it("refuses a member no BEFORE subscriber takes out that is no column, after the subscribers, through the AFTER_ERROR subscribers", async () => {
		const fixture = createPatchFixture();
		await expectParameterRefusal(() => fixture.service.update({ id: "id-1" }, { name: "new", sourceLanguage: "en" } as never), "propertyName=sourceLanguage reason=PATCH can write only selected writable physical columns");
		expect(fixture.before.mock.calls.some((call) => call[2] === EApiFunctionType.UPDATE)).toBe(true);
		expect(fixture.error.mock.calls.map((call) => [call[2], call[3]])).toEqual([[EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR]]);
		expect((fixture.error.mock.calls[0]?.[4] as { DATA: { properties: unknown } }).DATA.properties).toEqual({ name: "new", sourceLanguage: "en" });
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it.each([
		["an accessor member", () => Object.defineProperty({}, "sourceLanguage", { enumerable: true, get: () => "en" }), "propertyName=sourceLanguage reason=a patch member must be an enumerable data property"],
		["a non-enumerable member", () => Object.defineProperty({}, "sourceLanguage", { enumerable: false, value: "en" }), "propertyName=sourceLanguage reason=a patch member must be an enumerable data property"],
		["a symbol member", () => ({ [Symbol("member")]: "en" }), "propertyName=Symbol(member) reason=a patch member must be an enumerable data property"],
		["a function member", () => ({ sourceLanguage: () => "en" }), "propertyName=sourceLanguage reason=a patch member must hold plain data, not an executable value"],
		["a proxy member", () => ({ sourceLanguage: new Proxy({}, {}) }), "propertyName=sourceLanguage reason=a patch member must hold plain data, not a proxy"],
		["an array body", () => [], "propertyName=(patch) reason=a patch must be a data record"],
		["a proxy body", () => new Proxy({ name: "new" }, {}), "propertyName=(patch) reason=a patch must be a data record"],
		["a nested function in a member that is no column", () => ({ sourceLanguage: { resolve: () => "en" } }), "propertyName=sourceLanguage reason=a patch member must hold plain data, not an executable value"],
		["a nested function in a column", () => ({ metadata: { items: [() => "label"] } }), "propertyName=metadata reason=a patch member must hold plain data, not an executable value"],
		["a nested proxy", () => ({ metadata: { label: new Proxy({}, {}) } }), "propertyName=metadata reason=a patch member must hold plain data, not a proxy"],
		["a nested accessor", () => ({ metadata: Object.defineProperty({}, "label", { enumerable: true, get: () => "label" }) }), "propertyName=metadata reason=a patch member must hold plain data, not a symbol key, an accessor or a non-enumerable property"],
		["a class instance", () => ({ metadata: new (class PatchBox {})() }), "propertyName=metadata reason=a patch member must hold plain data, not a container other than a plain object"],
	])("refuses %s before the BEFORE subscribers", async (_label: string, createPatch: () => unknown, message: string) => {
		const fixture = createPatchFixture();
		await expectParameterRefusal(() => fixture.service.update({ id: "id-1" }, createPatch() as never), message);
		expect(fixture.before.mock.calls.some((call) => call[2] === EApiFunctionType.UPDATE)).toBe(false);
		expect(fixture.error.mock.calls.map((call) => call[3])).toEqual([EApiSubscriberOnType.AFTER_ERROR]);
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it.each([
		["the primary column", "id"],
		["the version column", "version"],
		["the update date column", "updatedAt"],
		["an unselected column", "secret"],
	])("refuses %s a BEFORE subscriber returns after taking out a member that is no column, through the AFTER_ERROR subscribers, and writes nothing", async (_label: string, key: string) => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? ({ [key]: "authored" } as never) : undefined));
		await expectParameterRefusal(() => fixture.service.update({ id: "id-1" }, { sourceLanguage: "en" } as never), `propertyName=${key} reason=PATCH can write only selected writable physical columns`);
		expect(fixture.error.mock.calls.map((call) => [call[2], call[3]])).toEqual([[EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR]]);
		expect(fixture.repository.createQueryBuilder).not.toHaveBeenCalled();
		expect(fixture.execute).not.toHaveBeenCalled();
		expect(fixture.reread).not.toHaveBeenCalled();
		expect(fixture.after.mock.calls.some((call) => call[2] === EApiFunctionType.UPDATE)).toBe(false);
	});

	it.each([
		["a top-level accessor", (trap: () => never) => Object.defineProperty({}, "name", { enumerable: true, get: trap }), "propertyName=name reason=a patch member must be an enumerable data property"],
		// Resolving an async subscriber's result reads `then` on it, a step of every promise, so that one read is let through.
		["a proxy", (trap: () => never) => new Proxy({ name: "new" }, { get: (_target: object, key: PropertyKey): unknown => (key === "then" ? undefined : trap()), getOwnPropertyDescriptor: trap, getPrototypeOf: trap, has: trap, ownKeys: trap }), "propertyName=(patch) reason=a patch must be a data record"],
	])("refuses %s a BEFORE subscriber returns without running its getter or trap", async (_label: string, createPatch: (trap: () => never) => object, message: string) => {
		const fixture = createPatchFixture();
		const trap = vi.fn((): never => {
			throw new Error("must not execute");
		});
		const returned: object = createPatch(trap);
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? (returned as never) : undefined));
		await expectParameterRefusal(() => fixture.service.update({ id: "id-1" }, { name: "incoming" }), message);
		expect(trap).not.toHaveBeenCalled();
		expect(fixture.error.mock.calls.map((call) => [call[2], call[3]])).toEqual([[EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR]]);
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it("hands the AFTER_ERROR subscribers no patch for a revoked proxy body, so the refusal is what the caller receives", async () => {
		const fixture = createPatchFixture();
		const { proxy, revoke } = Proxy.revocable({ name: "new" }, {});
		revoke();
		const seen: Array<unknown> = [];
		fixture.error.mockImplementation(async (_constructor, _entity, _functionType, _onType, context) => {
			const properties: unknown = (context.DATA as { properties?: object }).properties;
			seen.push(properties);
			// A subscriber that reads the patch it receives must not run into the live proxy.
			if (properties) Object.keys(properties);
		});
		await expect(fixture.service.update({ id: "id-1" }, proxy as never)).rejects.toMatchObject({ status: 400 });
		expect(fixture.error.mock.calls.map((call) => call[3])).toEqual([EApiSubscriberOnType.AFTER_ERROR]);
		expect(seen).toEqual([undefined]);
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it("hands the AFTER_ERROR subscribers no patch for a proxy a BEFORE subscriber returns", async () => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? (new Proxy({ name: "new" }, { get: (_target: object, key: PropertyKey): unknown => (key === "then" ? undefined : "trap") }) as never) : undefined));
		await expect(fixture.service.update({ id: "id-1" }, { name: "incoming" })).rejects.toMatchObject({ status: 400 });
		expect((fixture.error.mock.calls[0]?.[4] as { DATA: { properties?: unknown } }).DATA.properties).toBeUndefined();
	});

	it("hands the AFTER_ERROR subscribers a plain copy of a refused patch", async () => {
		const fixture = createPatchFixture();
		const patch: Record<string, unknown> = { name: "new", unknownMember: { label: "value" } };
		await expect(fixture.service.update({ id: "id-1" }, patch as never)).rejects.toMatchObject({ status: 400 });
		const properties: unknown = (fixture.error.mock.calls[0]?.[4] as { DATA: { properties?: unknown } }).DATA.properties;
		expect(properties).toEqual(patch);
		expect(properties).not.toBe(patch);
		expect((properties as { unknownMember: object }).unknownMember).not.toBe(patch.unknownMember);
	});

	it("hands the BEFORE_ERROR subscribers no criteria for revoked proxy criteria", async () => {
		const fixture = createPatchFixture();
		const { proxy, revoke } = Proxy.revocable({ id: "id-1" }, {});
		revoke();
		await expectDeveloperRefusal(() => fixture.service.update(proxy as never, { name: "new" }), "PATCH criteria must be plain data, but hold a proxy");
		expect(fixture.error.mock.calls.map((call) => call[3])).toEqual([EApiSubscriberOnType.BEFORE_ERROR]);
		expect((fixture.error.mock.calls[0]?.[4] as { DATA: { criteria?: unknown } }).DATA.criteria).toBeUndefined();
	});

	it("requires and retains every composite primary equality", async () => {
		const fixture = createPatchFixture();
		const tenant = fixture.columns.find((column) => column.propertyName === "tenantId")!;
		tenant.isPrimary = true;
		fixture.metadata.primaryColumns.push(tenant);
		await expectDeveloperRefusal(() => fixture.service.update({ id: "id-1" }, { name: "new" }), "PATCH requires a complete primary equality in every branch of its criteria");
		await fixture.service.update({ id: "id-1", tenantId: "a" }, { name: "new" });
		expect(fixture.reread.mock.calls[0]?.[0].where).toEqual({ id: "id-1", tenantId: "a" });
	});

	it.each([[], {}, { id: false }, { name: true }, null, { id: true, metadata: { label: true } }])("rejects projection fallback or incomplete/nonflat projection %j before query", async (select) => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? ({ select } as never) : undefined));
		await expectDeveloperRefusal(() => fixture.service.update({ id: "id-1" }, { name: "new" }), "PATCH ");
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it.each(["inherited", "accessor"])("rejects %s GET select without invoking it or querying", async (kind) => {
		const fixture = createPatchFixture();
		const getter = vi.fn(() => {
			throw new Error("must not execute");
		});
		const properties = kind === "inherited" ? Object.create({ select: { id: true, name: true } }) : Object.defineProperty({}, "select", { enumerable: true, get: getter });
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? properties : undefined));
		await expectDeveloperRefusal(() => fixture.service.update({ id: "id-1" }, { name: "new" }), "PATCH read options must be plain data");
		expect(getter).not.toHaveBeenCalled();
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it.each([
		["an eager relation", { isEager: true }],
		["a lazy relation", { isLazy: true }],
	])("reads the row of an entity with %s without loading it, and leaves its loading to the reread", async (_label: string, kind: { isEager?: boolean; isLazy?: boolean }) => {
		const fixture = createPatchFixture();
		Object.assign(fixture.metadata.relations[0]!, kind);
		await fixture.service.update({ id: "id-1" }, { name: "new" });
		expect(fixture.hydrate).toHaveBeenCalledOnce();
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ name: "new" });
		expect(fixture.reread).toHaveBeenCalledOnce();
		expect(fixture.reread.mock.calls[0]?.[0]).not.toHaveProperty("loadEagerRelations");
	});

	it("leaves the relation loads a GET subscriber asks for out of the read of the row and keeps them on the reread", async () => {
		const fixture = createPatchFixture();
		const loads = { join: { alias: "item", leftJoinAndSelect: { operator: "item.operator" } }, loadEagerRelations: true, loadRelationIds: { relations: ["operator"] }, order: { operator: { name: "ASC" } }, relationLoadStrategy: "query", relations: { operator: true } };
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? (loads as never) : undefined));
		await fixture.service.update({ id: "id-1" }, { name: "new" });
		const hydration = fixture.hydrate.mock.calls[0]?.[0] as Record<string, unknown>;
		expect(hydration.loadEagerRelations).toBe(false);
		for (const key of ["join", "loadRelationIds", "order", "relationLoadStrategy", "relations"]) expect(hydration).not.toHaveProperty(key);
		expect(fixture.reread.mock.calls[0]?.[0]).toMatchObject({ ...loads, cache: false, where: { id: "id-1" } });
	});

	it.each([
		["an empty key set", { id: In([]) }],
		["another key", { id: "id-2" }],
	])("answers the GET's 404 when a GET subscriber narrows the read to %s, as SAVE does", async (_label, where) => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? ({ where } as never) : undefined));
		fixture.hydrate.mockResolvedValue(null);
		const error: unknown = await fixture.service.update({ id: "id-1" }, { name: "new" }).catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(NotFoundException);
		expect(error).toMatchObject({ message: "UPDATEENTITY_NOT_FOUND", status: 404 });
		expect(fixture.hydrate).toHaveBeenCalledOnce();
		expect(fixture.execute).not.toHaveBeenCalled();
		const errors = fixture.error.mock.calls.map(([, , functionType, onType, , caught]) => [functionType, onType, caught]);
		expect(errors).toEqual([
			[EApiFunctionType.GET, EApiSubscriberOnType.AFTER_ERROR, error],
			[EApiFunctionType.UPDATE, EApiSubscriberOnType.AFTER_ERROR, error],
		]);
	});

	it("still refuses an initial row lock a GET subscriber asks for, without a read", async () => {
		const fixture = createPatchFixture();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? ({ lock: { mode: "pessimistic_write" } } as never) : undefined));
		await expectDeveloperRefusal(() => fixture.service.update({ id: "id-1" }, { name: "new" }), "PATCH requires a read without an initial row lock");
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it("answers 404 when the reread finds no row", async () => {
		const fixture = createPatchFixture();
		fixture.reread.mockResolvedValue(null);
		await expect(fixture.service.update({ id: "id-1" }, { name: "new" })).rejects.toMatchObject({ status: 404 });
	});

	it("rejects default embedded hydration but accepts an explicit direct projection", async () => {
		const fixture = createPatchFixture();
		fixture.columns.push({ ...fixture.columns[1]!, embeddedMetadata: {}, propertyName: "label", propertyPath: "nested.label" });
		await expectDeveloperRefusal(() => fixture.service.update({ id: "id-1" }, { name: "new" }), "PATCH default selection must not hydrate embedded columns");
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.GET ? { select: { id: true, name: true } } : undefined));
		await fixture.service.update({ id: "id-1" }, { name: "new" });
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ name: "new" });
		expect(fixture.reread.mock.calls[0]?.[0].select).toEqual({ id: true, name: true });
	});

	it.each(["id", "secret", "createdAt", "updatedAt", "version", "deletedAt", "generated", "readOnly", "unknown", "relation"])("rejects unselected, managed, primary or unknown supplied field %s", async (key) => {
		const fixture = createPatchFixture();
		await expect(fixture.service.update({ id: "id-1" }, { [key]: "new" })).rejects.toMatchObject({ status: 400 });
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it("validates subscriber replacement without invoking nested accessors, executable data or proxy traps", async () => {
		for (const kind of ["accessor", "function", "proxy"]) {
			const fixture = createPatchFixture();
			const trap = vi.fn(() => {
				throw new Error("must not execute");
			});
			const nested = kind === "accessor" ? Object.defineProperty({}, "value", { enumerable: true, get: trap }) : kind === "function" ? { value: trap } : new Proxy({}, { ownKeys: trap });
			fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? ({ metadata: nested } as never) : undefined));
			await expect(fixture.service.update({ id: "id-1" }, { name: "new" })).rejects.toMatchObject({ status: 400 });
			expect(trap).not.toHaveBeenCalled();
			expect(fixture.execute).not.toHaveBeenCalled();
			vi.restoreAllMocks();
		}
	});

	it("writes a valid subscriber replacement and keeps its nested values detached", async () => {
		const fixture = createPatchFixture();
		const replacement = { metadata: { label: "new" }, description: undefined };
		fixture.before.mockImplementation(async (_constructor, _entity, functionType) => (functionType === EApiFunctionType.UPDATE ? replacement : undefined));
		await fixture.service.update({ id: "id-1" }, { name: "incoming" });
		expect(fixture.builder.set).toHaveBeenCalledExactlyOnceWith({ metadata: { label: "new" } });
		expect(fixture.builder.set.mock.calls[0]?.[0].metadata).not.toBe(replacement.metadata);
	});

	it.each([0, undefined, 2])("rejects affected=%s inside the owner and never publishes successful UPDATE AFTER", async (affected) => {
		const fixture = createPatchFixture();
		fixture.execute.mockResolvedValue({ affected });
		await expect(fixture.service.update({ id: "id-1" }, { name: "new" })).rejects.toMatchObject({ status: affected === 0 ? 404 : 500 });
		expect(fixture.reread).not.toHaveBeenCalled();
		expect(fixture.after.mock.calls.some((call) => call[2] === EApiFunctionType.UPDATE)).toBe(false);
		expect(fixture.transaction.queryRunner.rollbackTransaction).toHaveBeenCalledOnce();
	});

	it("retains soft-delete visibility on SQL writes while reloading the immutable primary tuple", async () => {
		const fixture = createPatchFixture();
		fixture.metadata.deleteDateColumn = fixture.columns.find((column) => column.propertyName === "deletedAt");
		await fixture.service.update({ id: "id-1", status: "INACTIVE" }, { status: "ACTIVE" });
		expect(fixture.builder.where).toHaveBeenCalledWith({ deletedAt: IsNull(), id: Equal("id-1"), status: Equal("INACTIVE") });
		expect(fixture.reread.mock.calls[0]?.[0].where).toEqual({ id: "id-1" });
	});

	it.each([
		["IsNull()", IsNull(), IsNull()],
		["In([...])", In(["operator-1"]), In(["operator-1"])],
		["Equal(literal)", Equal("operator-1"), Equal("operator-1")],
		// The scope merge writes a literal as its equality.
		["a plain literal", "operator-1", Equal("operator-1")],
	])("checks %s on a relation through the locking key read and leaves it out of the UPDATE", async (_label: string, value: unknown, readValue: unknown) => {
		const fixture = createPatchFixture();
		await fixture.service.update({ id: "id-1", operator: value } as never, { name: "new" });
		expect(fixture.repository.find).toHaveBeenCalledOnce();
		expect(fixture.repository.find.mock.calls[0]?.[0]).toMatchObject({ lock: { mode: "pessimistic_write" }, where: { id: Equal("id-1"), operator: readValue } });
		expect(fixture.builder.where).toHaveBeenCalledExactlyOnceWith({ id: Equal("id-1") });
	});

	it("answers not found when the locking key read finds no row for a literal on a relation, and runs no UPDATE", async () => {
		const fixture = createPatchFixture();
		fixture.repository.find.mockResolvedValue([]);
		await expect(fixture.service.update({ id: "id-1", operator: "operator-1" } as never, { name: "new" })).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
		expect(fixture.execute).not.toHaveBeenCalled();
	});

	it("keeps a condition on the row's own columns in one UPDATE without the key read", async () => {
		const fixture = createPatchFixture();
		await fixture.service.update({ id: "id-1", operatorId: "operator-1" } as never, { name: "new" });
		expect(fixture.repository.find).not.toHaveBeenCalled();
		expect(fixture.builder.where).toHaveBeenCalledExactlyOnceWith({ id: Equal("id-1"), operatorId: Equal("operator-1") });
	});

	it("fresh-reads an empty patch under its complete scope without UPDATE or version advancement", async () => {
		const fixture = createPatchFixture();
		fixture.metadata.deleteDateColumn = fixture.columns.find((column) => column.propertyName === "deletedAt");
		await fixture.service.update({ id: "id-1", tenantId: "a" }, { name: undefined });
		expect(fixture.repository.createQueryBuilder).not.toHaveBeenCalled();
		expect(fixture.reread.mock.calls[0]?.[0]).toMatchObject({ cache: false, where: { deletedAt: IsNull(), id: Equal("id-1"), tenantId: Equal("a") } });
		expect(fixture.after.mock.calls.filter((call) => call[2] === EApiFunctionType.UPDATE)).toHaveLength(1);
	});

	it.each([EApiFunctionTransactionMode.NONE, EApiFunctionTransactionMode.SUPPORTS])("refuses PATCH with %s when the method is declared, before any call", (mode) => {
		const fixture = createPatchFixture();
		expect(() => buildUpdateService(fixture.baseRepository, mode, EApiFunctionUpdatePersistenceMode.PATCH)).toThrow('[NestJS-Crud-Automator] Function "UpdateService.update": PATCH persistence needs transaction mode REQUIRED or MANDATORY');
		expect(fixture.repository.findOne).not.toHaveBeenCalled();
		expect(fixture.transaction.dataSource.createQueryRunner).not.toHaveBeenCalled();
	});

	it("refuses PATCH without a transaction when the method is declared", () => {
		expect(() => ApiFunctionUpdate({ entity: UpdateEntity, persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH })({}, "rename", { value: undefined })).toThrow('[NestJS-Crud-Automator] Function "Object.rename": PATCH persistence needs transaction mode REQUIRED or MANDATORY');
	});

	it("declares PATCH in MANDATORY transaction mode", () => {
		expect(() => ApiFunctionUpdate({ entity: UpdateEntity, persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.MANDATORY } })({}, "rename", { value: undefined })).not.toThrow();
	});
});
