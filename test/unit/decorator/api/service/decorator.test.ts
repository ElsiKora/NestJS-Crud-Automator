import { ApiService } from "@decorator/api/service/decorator";
import { ApiControllerGeneratedDisabledFunction } from "@class/api/controller/generated/disabled-function.class";
import { ApiControllerGeneratedFunctionCapability } from "@class/api/controller/generated/function-capability.class";
import { ApiFunctionTransactionScope } from "@class/api/function/transaction/scope.class";
import { ApiServiceBase } from "@class/api/service-base.class";
import { ApiSubscriberExecutor } from "@class/api/subscriber/executor.class";
import { EApiFunctionTransactionMode, EApiFunctionType, EApiFunctionUpdatePersistenceMode, EApiSubscriberOnType } from "@enum/decorator/api";
import type { TApiServiceProperties } from "@type/decorator/api/service";
import type { EntityManager } from "typeorm";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTransactionFixture } from "@test/unit/fixture";

class ServiceEntity {
	public id!: string;
	public name!: string;
	public count!: number;
}

describe("ApiService", () => {
	it("rejects persistence mode outside the generated UPDATE configuration", () => {
		expect(() => ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.GET]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.SUPPORTS } } } } as unknown as TApiServiceProperties<ServiceEntity>)).toThrow("only supported for UPDATE");
	});

	it.each([undefined, EApiFunctionTransactionMode.NONE, EApiFunctionTransactionMode.SUPPORTS])("refuses at class decoration a generated PATCH update in transaction mode %s", (mode) => {
		expect(() => {
			@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, ...(mode ? { transaction: { mode } } : {}) } } } as TApiServiceProperties<ServiceEntity>)
			class PatchSupportsService {
				public constructor(public repository: unknown) {}
			}

			return PatchSupportsService;
		}).toThrow('[NestJS-Crud-Automator] Function "PatchSupportsService.update": PATCH persistence needs transaction mode REQUIRED or MANDATORY');
	});

	it.each([EApiFunctionTransactionMode.REQUIRED, EApiFunctionTransactionMode.MANDATORY])("declares a generated PATCH update in transaction mode %s", (mode) => {
		expect(() => {
			@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode } } } })
			class PatchTransactionService {
				public constructor(public repository: unknown) {}
			}

			return PatchTransactionService;
		}).not.toThrow();
	});

	it("declares a generated SAVE update in any transaction mode", () => {
		expect(() => {
			@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.SAVE, transaction: { mode: EApiFunctionTransactionMode.NONE } } } })
			class SaveNoneService {
				public constructor(public repository: unknown) {}
			}

			return SaveNoneService;
		}).not.toThrow();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("wires CRUD methods to repository operations", async () => {
		type TRepository = {
			save: (entity: Partial<ServiceEntity>) => Promise<ServiceEntity>;
			findOne: (options?: { where?: Partial<ServiceEntity> }) => Promise<ServiceEntity | null>;
			findAndCount: (options?: { skip?: number; take?: number }) => Promise<[Array<ServiceEntity>, number]>;
			find: (options?: { where?: Partial<ServiceEntity> }) => Promise<Array<ServiceEntity>>;
			remove: (entity: ServiceEntity) => Promise<ServiceEntity>;
		};

		const repository: TRepository = {
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
			findOne: vi.fn(async (options?: { where?: Partial<ServiceEntity> }) => ({
				id: options?.where?.id ?? "id-1",
				name: "existing",
				count: 1,
			})),
			findAndCount: vi.fn(async (options?: { skip?: number; take?: number }) => {
				void options;
				return [[{ id: "id-1", name: "list", count: 1 }], 1] as [Array<ServiceEntity>, number];
			}),
			find: vi.fn(async (options?: { where?: Partial<ServiceEntity> }) => {
				void options;
				return [{ id: "id-2", name: "many", count: 2 }];
			}),
			remove: vi.fn(async (entity: ServiceEntity) => entity),
		};

		@ApiService({ entity: ServiceEntity })
		class Service {
			public constructor(public repository: TRepository) {}
		}

		const service = new Service(repository) as Service & Record<string, any>;

		const created = await service.create({ id: "id-1", name: "created", count: 1 });
		expect(repository.save).toHaveBeenCalledWith({ id: "id-1", name: "created", count: 1 });
		expect(created).toMatchObject({ id: "id-1", name: "created" });

		const found = await service.get({ where: { id: "id-1" } });
		expect(repository.findOne).toHaveBeenCalledWith({ where: { id: "id-1" } });
		expect(found).toMatchObject({ id: "id-1", name: "existing" });

		const list = await service.getList({ skip: 0, take: 1 });
		expect(repository.findAndCount).toHaveBeenCalledWith({ skip: 0, take: 1 });
		expect(list.items).toHaveLength(1);
		expect(list.totalCount).toBe(1);

		const many = await service.getMany({ where: { id: "id-2" } });
		expect(repository.find).toHaveBeenCalledWith({ where: { id: "id-2" } });
		expect(many).toHaveLength(1);

		const updated = await service.update({ id: "id-1" }, { name: "updated" });
		expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ id: "id-1", name: "updated" }));
		expect(updated).toMatchObject({ id: "id-1", name: "updated" });

		const deleted = await service.delete({ id: "id-1" });
		expect(repository.remove).toHaveBeenCalledWith(expect.objectContaining({ id: "id-1" }));
		expect(deleted).toBeUndefined();
	});

	it("does not override existing instance methods", async () => {
		type TRepository = {
			save: (entity: Partial<ServiceEntity>) => Promise<ServiceEntity>;
			findAndCount: () => Promise<[Array<{ id: string }>, number]>;
		};
		const repository: TRepository = {
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
			findAndCount: vi.fn(async () => [[{ id: "id-1" }], 1] as [Array<{ id: string }>, number]),
		};

		const customCreate = vi.fn(async (_entity: Partial<ServiceEntity>) => {
			void _entity;
			return { id: "custom" } as ServiceEntity;
		});
		const customGetList = vi.fn(async (_options: { skip?: number; take?: number }) => {
			void _options;
			return { count: 0, currentPage: 0, isTotalCountExact: true, items: [], totalCount: 0, totalPages: 0 };
		});

		@ApiService({ entity: ServiceEntity })
		class CustomService {
			public create = customCreate;
			public getList = customGetList;

			public constructor(public repository: TRepository) {}
		}

		const service = new CustomService(repository) as CustomService & Record<string, any>;

		await service.create({ id: "id-1" });
		await service.getList({ skip: 0, take: 1 });

		expect(customCreate).toHaveBeenCalled();
		expect(customGetList).toHaveBeenCalled();
		expect(repository.save).not.toHaveBeenCalled();
		expect(repository.findAndCount).not.toHaveBeenCalled();
	});

	it("does not override existing prototype methods", async () => {
		const repository = {
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
		};
		const customCreate = vi.fn(async (_entity: Partial<ServiceEntity>) => {
			void _entity;

			return { id: "prototype-custom" } as ServiceEntity;
		});

		@ApiService({ entity: ServiceEntity })
		class CustomService {
			public constructor(public repository: unknown) {}

			public async create(entity: Partial<ServiceEntity>): Promise<ServiceEntity> {
				return await customCreate(entity);
			}
		}

		const service = new CustomService(repository) as CustomService & Record<string, any>;
		const created = await service.create({ id: "id-1" });

		expect(created).toMatchObject({ id: "prototype-custom" });
		expect(customCreate).toHaveBeenCalledWith({ id: "id-1" });
		expect(repository.save).not.toHaveBeenCalled();
	});

	it("does not override inherited prototype methods", async () => {
		const repository = {
			remove: vi.fn(async (entity: ServiceEntity) => entity),
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
		};
		const customCreate = vi.fn(async (_entity: Partial<ServiceEntity>) => {
			void _entity;

			return { id: "inherited-create" } as ServiceEntity;
		});
		const customDelete = vi.fn(async (_criteria: Partial<ServiceEntity>) => {
			void _criteria;

			return { id: "inherited-delete" } as ServiceEntity;
		});

		class BaseService {
			public constructor(public repository: unknown) {}

			public async create(entity: Partial<ServiceEntity>): Promise<ServiceEntity> {
				return await customCreate(entity);
			}

			public async delete(criteria: Partial<ServiceEntity>): Promise<ServiceEntity> {
				return await customDelete(criteria);
			}
		}

		@ApiService({ entity: ServiceEntity })
		class CustomService extends BaseService {}

		const service = new CustomService(repository) as CustomService & Record<string, any>;
		const created = await service.create({ id: "id-1" });
		const deleted = await service.delete({ id: "id-1" });

		expect(created).toMatchObject({ id: "inherited-create" });
		expect(deleted).toMatchObject({ id: "inherited-delete" });
		expect(customCreate).toHaveBeenCalledWith({ id: "id-1" });
		expect(customDelete).toHaveBeenCalledWith({ id: "id-1" });
		expect(repository.save).not.toHaveBeenCalled();
		expect(repository.remove).not.toHaveBeenCalled();
	});

	it("defines generated methods over ApiServiceBase stubs", async () => {
		const repository = {
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity, id: "generated" }) as ServiceEntity),
		};

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		@ApiService({ entity: ServiceEntity })
		class Service extends ApiServiceBase<ServiceEntity> {
			public constructor(public repository: unknown) {
				super();
			}
		}

		const service = new Service(repository) as Service & Record<string, any>;
		const created = await service.create({ name: "created" });

		expect(repository.save).toHaveBeenCalledWith({ name: "created" });
		expect(created).toMatchObject({ id: "generated", name: "created" });
	});

	it("keeps generated create non-transactional by default", async () => {
		const transaction = createTransactionFixture();
		const repository = {
			manager: {
				dataSource: transaction.dataSource,
			},
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
		};

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		@ApiService({ entity: ServiceEntity })
		class Service {
			public constructor(public repository: unknown) {}
		}

		const service = new Service(repository) as Service & Record<string, any>;
		const created = await service.create({ id: "id-1", name: "created", count: 1 });

		expect(repository.save).toHaveBeenCalledWith({ id: "id-1", name: "created", count: 1 });
		expect(transaction.dataSource.createQueryRunner).not.toHaveBeenCalled();
		expect(created).toMatchObject({ id: "id-1", name: "created" });
	});

	it("opens transactions for configured generated create functions", async () => {
		const eventRepository = {
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity, id: "event" }) as ServiceEntity),
		};
		const eventManager = {
			getRepository: vi.fn(() => eventRepository),
		};
		const transaction = createTransactionFixture(eventManager as unknown as EntityManager);
		const repository = {
			manager: {
				dataSource: transaction.dataSource,
			},
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity, id: "repo" }) as ServiceEntity),
		};

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		@ApiService({
			entity: ServiceEntity,
			functions: {
				[EApiFunctionType.CREATE]: {
					transaction: { mode: EApiFunctionTransactionMode.REQUIRED },
				},
			},
		})
		class Service {
			public constructor(public repository: unknown) {}
		}

		const service = new Service(repository) as Service & Record<string, any>;
		const created = await service.create({ name: "created", count: 1 });

		expect(transaction.dataSource.createQueryRunner).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.connect).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.startTransaction).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.release).toHaveBeenCalledTimes(1);
		expect(eventManager.getRepository).toHaveBeenCalledWith(ServiceEntity);
		expect(eventRepository.save).toHaveBeenCalledWith({ name: "created", count: 1 });
		expect(repository.save).not.toHaveBeenCalled();
		expect(created).toMatchObject({ id: "event", name: "created" });
	});

	it("opens one transaction for configured generated update functions including internal get", async () => {
		const existingEntity: ServiceEntity = { count: 1, id: "id-1", name: "existing" };
		const eventRepository = {
			findOne: vi.fn(async () => existingEntity),
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
		};
		const eventManager = {
			getRepository: vi.fn(() => eventRepository),
		};
		const transaction = createTransactionFixture(eventManager as unknown as EntityManager);
		const repository = {
			findOne: vi.fn(async () => existingEntity),
			manager: {
				dataSource: transaction.dataSource,
			},
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity, id: "repo" }) as ServiceEntity),
		};

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		@ApiService({
			entity: ServiceEntity,
			functions: {
				[EApiFunctionType.UPDATE]: {
					transaction: { mode: EApiFunctionTransactionMode.REQUIRED },
				},
			},
		})
		class Service {
			public constructor(public repository: unknown) {}
		}

		const service = new Service(repository) as Service & Record<string, any>;
		const updated = await service.update({ id: "id-1" }, { name: "updated" });

		expect(transaction.dataSource.createQueryRunner).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.rollbackTransaction).not.toHaveBeenCalled();
		expect(transaction.queryRunner.release).toHaveBeenCalledTimes(1);
		expect(eventManager.getRepository).toHaveBeenCalledWith(ServiceEntity);
		expect(eventRepository.findOne).toHaveBeenCalledWith({ where: { id: "id-1" } });
		expect(eventRepository.save).toHaveBeenCalledWith(expect.objectContaining({ id: "id-1", name: "updated" }));
		expect(repository.findOne).not.toHaveBeenCalled();
		expect(repository.save).not.toHaveBeenCalled();
		expect(updated).toMatchObject({ id: "id-1", name: "updated" });
	});

	it("opens one transaction for configured generated delete functions including internal get", async () => {
		const existingEntity: ServiceEntity = { count: 1, id: "id-1", name: "existing" };
		const eventRepository = {
			findOne: vi.fn(async () => existingEntity),
			remove: vi.fn(async (entity: ServiceEntity) => entity),
		};
		const eventManager = {
			getRepository: vi.fn(() => eventRepository),
		};
		const transaction = createTransactionFixture(eventManager as unknown as EntityManager);
		const repository = {
			findOne: vi.fn(async () => existingEntity),
			manager: {
				dataSource: transaction.dataSource,
			},
			remove: vi.fn(async (entity: ServiceEntity) => entity),
		};

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		@ApiService({
			entity: ServiceEntity,
			functions: {
				[EApiFunctionType.DELETE]: {
					transaction: { mode: EApiFunctionTransactionMode.REQUIRED },
				},
			},
		})
		class Service {
			public constructor(public repository: unknown) {}
		}

		const service = new Service(repository) as Service & Record<string, any>;
		const deleted = await service.delete({ id: "id-1" });

		expect(transaction.dataSource.createQueryRunner).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
		expect(transaction.queryRunner.rollbackTransaction).not.toHaveBeenCalled();
		expect(transaction.queryRunner.release).toHaveBeenCalledTimes(1);
		expect(eventManager.getRepository).toHaveBeenCalledWith(ServiceEntity);
		expect(eventRepository.findOne).toHaveBeenCalledWith({ where: { id: "id-1" } });
		expect(eventRepository.remove).toHaveBeenCalledWith(existingEntity);
		expect(repository.findOne).not.toHaveBeenCalled();
		expect(repository.remove).not.toHaveBeenCalled();
		expect(deleted).toBeUndefined();
	});

	it("fires before_error for generated mandatory transaction preflight failures", async () => {
		const repository = {
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
		};
		const errorSpy = vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);

		@ApiService({
			entity: ServiceEntity,
			functions: {
				[EApiFunctionType.CREATE]: {
					transaction: { mode: EApiFunctionTransactionMode.MANDATORY },
				},
			},
		})
		class Service {
			public constructor(public repository: unknown) {}
		}

		const service = new Service(repository) as Service & Record<string, any>;

		await expect(service.create({ name: "created" })).rejects.toThrow("ApiFunction transaction mode MANDATORY requires an active transaction");
		expect(errorSpy).toHaveBeenCalledWith(expect.any(Function), expect.any(ServiceEntity), EApiFunctionType.CREATE, EApiSubscriberOnType.BEFORE_ERROR, expect.any(Object), expect.any(Error));
		expect(repository.save).not.toHaveBeenCalled();
	});

	it("fires before_error for generated none transaction preflight failures", async () => {
		const errorSpy = vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);
		const eventManager = {
			getRepository: vi.fn(),
		} as unknown as EntityManager;
		const { dataSource } = createTransactionFixture(eventManager);
		const repository = {
			manager: { dataSource },
			save: vi.fn(async (entity: Partial<ServiceEntity>) => ({ ...entity }) as ServiceEntity),
		};

		@ApiService({
			entity: ServiceEntity,
			functions: {
				[EApiFunctionType.CREATE]: {
					transaction: { mode: EApiFunctionTransactionMode.NONE },
				},
			},
		})
		class Service {
			public constructor(public repository: unknown) {}
		}

		const service = new Service(repository) as Service & Record<string, any>;

		await expect(ApiFunctionTransactionScope.runWithDataSource(dataSource, { name: "noneMode" }, async () => await service.create({ name: "created" }))).rejects.toThrow("ApiFunction transaction mode NONE cannot run inside an active transaction");
		expect(errorSpy).toHaveBeenCalledWith(expect.any(Function), expect.any(ServiceEntity), EApiFunctionType.CREATE, EApiSubscriberOnType.BEFORE_ERROR, expect.any(Object), expect.any(Error));
		expect(repository.save).not.toHaveBeenCalled();
	});

	describe("a function disabled with generation.isEnabled: false", () => {
		const GENERATED_FUNCTION_TYPES: ReadonlyArray<EApiFunctionType> = [EApiFunctionType.CREATE, EApiFunctionType.DELETE, EApiFunctionType.GET, EApiFunctionType.GET_LIST, EApiFunctionType.GET_MANY, EApiFunctionType.UPDATE];

		/**
		 * Builds a repository whose every method records its calls.
		 * @returns {Record<string, ReturnType<typeof vi.fn>>} Repository.
		 */
		function createRepository(): Record<string, ReturnType<typeof vi.fn>> {
			return { find: vi.fn(async () => []), findAndCount: vi.fn(async () => [[], 0]), findOne: vi.fn(async () => ({ id: "id-1" })), remove: vi.fn(async (entity: unknown) => entity), save: vi.fn(async (entity: unknown) => entity) };
		}

		it.each(GENERATED_FUNCTION_TYPES)("rejects every call of a disabled %s function, naming the service, the function and the switch", async (functionType: EApiFunctionType) => {
			const repository: Record<string, ReturnType<typeof vi.fn>> = createRepository();
			const name: string = functionType.replaceAll(/([A-Z])/g, "_$1").toUpperCase();

			@ApiService({ entity: ServiceEntity, functions: { [functionType]: { generation: { isEnabled: false } } } })
			class DisabledFunctionService extends ApiServiceBase<ServiceEntity> {
				public constructor(public repository: unknown) {
					super();
				}
			}

			const service: DisabledFunctionService = new DisabledFunctionService(repository);
			const call: () => Promise<unknown> = Reflect.get(service, functionType) as () => Promise<unknown>;

			expect(Object.prototype.hasOwnProperty.call(service, functionType)).toBe(true);
			expect(call).not.toBe(Reflect.get(ApiServiceBase.prototype, functionType));
			await expect(Reflect.apply(call, service, [{ where: { id: "id-1" } }, { name: "changed" }])).rejects.toThrow(`[NestJS-Crud-Automator] Function "DisabledFunctionService.${functionType}" is disabled: @ApiService sets functions.${functionType}.generation.isEnabled to false, so the service has no ${name} function to call.`);

			for (const method of Object.values(repository)) {
				expect(method).not.toHaveBeenCalled();
			}

			expect(ApiControllerGeneratedDisabledFunction.isDisabled(service, functionType)).toBe(true);
			// A REQUEST-scoped or lazily created controller reaches the function only at request time, where the disabled function names itself.
			expect(() => ApiControllerGeneratedFunctionCapability.resolve(service, functionType, functionType as never, ServiceEntity)).toThrow(`[NestJS-Crud-Automator] Function "DisabledFunctionService.${functionType}" is disabled: @ApiService sets functions.${functionType}.generation.isEnabled to false`);
			expect(() => ApiControllerGeneratedFunctionCapability.resolveTransactionMode(service, functionType, functionType as never, ServiceEntity)).toThrow(`Function "DisabledFunctionService.${functionType}" is disabled`);
			expect(() => ApiControllerGeneratedFunctionCapability.resolve(service, functionType, functionType as never, ServiceEntity)).not.toThrow("is not protected by its built-in decorator");
		});

		it("keeps generating the functions a read-only service leaves out of the map", async () => {
			const repository: Record<string, ReturnType<typeof vi.fn>> = createRepository();

			@ApiService({
				entity: ServiceEntity,
				functions: {
					[EApiFunctionType.CREATE]: { generation: { isEnabled: false } },
					[EApiFunctionType.DELETE]: { generation: { isEnabled: false } },
					[EApiFunctionType.GET]: { generation: { isEnabled: true }, transaction: { mode: EApiFunctionTransactionMode.SUPPORTS } },
					[EApiFunctionType.UPDATE]: { generation: { isEnabled: false } },
				},
			})
			class ReadOnlyService extends ApiServiceBase<ServiceEntity> {
				public constructor(public repository: unknown) {
					super();
				}
			}

			const service: ReadOnlyService = new ReadOnlyService(repository);

			await expect(service.get({ where: { id: "id-1" } })).resolves.toMatchObject({ id: "id-1" });
			await expect(service.getMany({ where: { id: "id-1" } })).resolves.toEqual([]);
			await expect(service.create({ name: "created" })).rejects.toThrow('Function "ReadOnlyService.create" is disabled');
			await expect(service.update({ id: "id-1" }, { name: "changed" })).rejects.toThrow('Function "ReadOnlyService.update" is disabled');
			await expect(service.delete({ id: "id-1" })).rejects.toThrow('Function "ReadOnlyService.delete" is disabled');
			expect(repository.save).not.toHaveBeenCalled();
			expect(repository.remove).not.toHaveBeenCalled();

			for (const functionType of [EApiFunctionType.GET, EApiFunctionType.GET_LIST, EApiFunctionType.GET_MANY]) {
				expect(ApiControllerGeneratedDisabledFunction.isDisabled(service, functionType)).toBe(false);
			}
		});

		it("refuses at class decoration a class that declares its own method of a disabled function", () => {
			expect(() => {
				@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.CREATE]: { generation: { isEnabled: false } } } })
				class OwnCreateService extends ApiServiceBase<ServiceEntity> {
					public override create(): Promise<ServiceEntity> {
						return Promise.resolve({ id: "own" } as ServiceEntity);
					}
				}

				return OwnCreateService;
			}).toThrow('[NestJS-Crud-Automator] Service "OwnCreateService" declares its own create method and also disables the CREATE function with functions.create.generation.isEnabled: false. Remove the method, or remove that entry');
		});

		it("refuses at class decoration a method a parent class declares", () => {
			class ParentService extends ApiServiceBase<ServiceEntity> {
				public override getList(): never {
					throw new Error("parent");
				}
			}

			expect(() => ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.GET_LIST]: { generation: { isEnabled: false } } } })(class ChildService extends ParentService {})).toThrow('Service "ChildService" declares its own getList method and also disables the GET_LIST function');
		});

		it("refuses at construction an instance field of a disabled function", () => {
			@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.DELETE]: { generation: { isEnabled: false } } } })
			class FieldDeleteService {
				public delete: () => Promise<void> = async (): Promise<void> => undefined;
			}

			expect(() => new FieldDeleteService()).toThrow('Service "FieldDeleteService" declares its own delete method and also disables the DELETE function');
		});

		describe("on a service that extends another @ApiService", () => {
			it("lets a child disable functions its parent generates, without refusing the parent's generated functions as its own", async () => {
				const repository: Record<string, ReturnType<typeof vi.fn>> = createRepository();

				@ApiService({ entity: ServiceEntity })
				class ParentFullService extends ApiServiceBase<ServiceEntity> {
					public constructor(public repository: unknown) {
						super();
					}
				}

				@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.CREATE]: { generation: { isEnabled: false } }, [EApiFunctionType.GET]: { generation: { isEnabled: false } } } })
				class ChildReadlessService extends ParentFullService {}

				const child: ChildReadlessService = new ChildReadlessService(repository);
				const parent: ParentFullService = new ParentFullService(repository);

				await expect(child.get({ where: { id: "id-1" } })).rejects.toThrow('Function "ChildReadlessService.get" is disabled');
				await expect(child.create({ name: "created" })).rejects.toThrow('Function "ChildReadlessService.create" is disabled');
				await expect(child.getMany({ where: { id: "id-1" } })).resolves.toEqual([]);
				expect(ApiControllerGeneratedDisabledFunction.isDisabled(child, EApiFunctionType.GET)).toBe(true);
				expect(ApiControllerGeneratedDisabledFunction.isDisabled(child, EApiFunctionType.GET_MANY)).toBe(false);
				expect(repository.save).not.toHaveBeenCalled();
				expect(repository.findOne).not.toHaveBeenCalled();
				await expect(parent.get({ where: { id: "id-1" } })).resolves.toMatchObject({ id: "id-1" });
				expect(ApiControllerGeneratedDisabledFunction.isDisabled(parent, EApiFunctionType.GET)).toBe(false);
			});

			it("does not let a parent's disabled function leak into a child that generates it", async () => {
				const repository: Record<string, ReturnType<typeof vi.fn>> = createRepository();

				@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.CREATE]: { generation: { isEnabled: false } }, [EApiFunctionType.GET]: { generation: { isEnabled: false } } } })
				class ParentReadlessService extends ApiServiceBase<ServiceEntity> {
					public constructor(public repository: unknown) {
						super();
					}
				}

				@ApiService({ entity: ServiceEntity })
				class ChildFullService extends ParentReadlessService {}

				const child: ChildFullService = new ChildFullService(repository);
				const parent: ParentReadlessService = new ParentReadlessService(repository);

				await expect(child.get({ where: { id: "id-1" } })).resolves.toMatchObject({ id: "id-1" });
				expect(ApiControllerGeneratedDisabledFunction.isDisabled(child, EApiFunctionType.GET)).toBe(false);
				expect(ApiControllerGeneratedDisabledFunction.isDisabled(child, EApiFunctionType.CREATE)).toBe(false);
				expect(ApiControllerGeneratedFunctionCapability.resolveTransactionMode(child, EApiFunctionType.CREATE, EApiFunctionType.CREATE, ServiceEntity)).toBe(EApiFunctionTransactionMode.SUPPORTS);
				await expect(parent.get({ where: { id: "id-1" } })).rejects.toThrow('Function "ParentReadlessService.get" is disabled');
			});

			it("governs a generated function by the config of the class being constructed", () => {
				@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.GET]: { transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } } })
				class ParentRequiredService extends ApiServiceBase<ServiceEntity> {}

				@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.GET]: { transaction: { mode: EApiFunctionTransactionMode.SUPPORTS } } } })
				class ChildSupportsService extends ParentRequiredService {}

				expect(ApiControllerGeneratedFunctionCapability.resolveTransactionMode(new ChildSupportsService(), EApiFunctionType.GET, EApiFunctionType.GET, ServiceEntity)).toBe(EApiFunctionTransactionMode.SUPPORTS);
				expect(ApiControllerGeneratedFunctionCapability.resolveTransactionMode(new ParentRequiredService(), EApiFunctionType.GET, EApiFunctionType.GET, ServiceEntity)).toBe(EApiFunctionTransactionMode.REQUIRED);
			});

			it("still refuses a child's own instance field and keeps it when the child generates the function", () => {
				@ApiService({ entity: ServiceEntity })
				class ParentFieldService extends ApiServiceBase<ServiceEntity> {}

				@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.DELETE]: { generation: { isEnabled: false } } } })
				class ChildFieldDeleteService extends ParentFieldService {
					public override delete: () => Promise<void> = async (): Promise<void> => undefined;
				}

				const ownGet: () => Promise<ServiceEntity> = async (): Promise<ServiceEntity> => ({ id: "own" }) as ServiceEntity;

				@ApiService({ entity: ServiceEntity })
				class ChildFieldGetService extends ParentFieldService {
					public override get: () => Promise<ServiceEntity> = ownGet;
				}

				expect(() => new ChildFieldDeleteService()).toThrow('Service "ChildFieldDeleteService" declares its own delete method and also disables the DELETE function');
				expect(new ChildFieldGetService().get).toBe(ownGet);
			});

			it("runs a method the child declares instead of the function its parent generates", async () => {
				const repository: Record<string, ReturnType<typeof vi.fn>> = createRepository();

				@ApiService({ entity: ServiceEntity })
				class ParentGeneratingService extends ApiServiceBase<ServiceEntity> {
					public constructor(public repository: unknown) {
						super();
					}
				}

				@ApiService({ entity: ServiceEntity })
				class ChildOwnGetService extends ParentGeneratingService {
					public override async get(): Promise<ServiceEntity> {
						return { id: "own" } as ServiceEntity;
					}
				}

				const child: ChildOwnGetService = new ChildOwnGetService(repository);

				expect(Object.prototype.hasOwnProperty.call(child, EApiFunctionType.GET)).toBe(false);
				await expect(child.get()).resolves.toEqual({ id: "own" });
				expect(repository.findOne).not.toHaveBeenCalled();
				expect(() => ApiControllerGeneratedFunctionCapability.resolve(child, EApiFunctionType.GET, EApiFunctionType.GET, ServiceEntity)).toThrow("Generated get service function is not protected by its built-in decorator");
				await expect(child.getMany({ where: { id: "id-1" } })).resolves.toEqual([]);
				await expect(new ParentGeneratingService(repository).get({ where: { id: "id-1" } })).resolves.toMatchObject({ id: "id-1" });
			});

			it("runs a method the child declares instead of the function its parent disables", async () => {
				const repository: Record<string, ReturnType<typeof vi.fn>> = createRepository();

				@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.GET]: { generation: { isEnabled: false } } } })
				class ParentDisablingService extends ApiServiceBase<ServiceEntity> {
					public constructor(public repository: unknown) {
						super();
					}
				}

				@ApiService({ entity: ServiceEntity })
				class ChildOwnGetService extends ParentDisablingService {
					public override async get(): Promise<ServiceEntity> {
						return { id: "own" } as ServiceEntity;
					}
				}

				const child: ChildOwnGetService = new ChildOwnGetService(repository);

				expect(Object.prototype.hasOwnProperty.call(child, EApiFunctionType.GET)).toBe(false);
				expect(ApiControllerGeneratedDisabledFunction.isDisabled(child, EApiFunctionType.GET)).toBe(false);
				await expect(child.get()).resolves.toEqual({ id: "own" });
				expect(repository.findOne).not.toHaveBeenCalled();
				await expect(new ParentDisablingService(repository).get({ where: { id: "id-1" } })).rejects.toThrow('Function "ParentDisablingService.get" is disabled');
			});

			it("still refuses at class decoration a child that declares a method and disables it", () => {
				@ApiService({ entity: ServiceEntity })
				class ParentGeneratingService extends ApiServiceBase<ServiceEntity> {}

				expect(() => {
					@ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.GET]: { generation: { isEnabled: false } } } })
					class ChildOwnDisabledGetService extends ParentGeneratingService {
						public override async get(): Promise<ServiceEntity> {
							return { id: "own" } as ServiceEntity;
						}
					}

					return ChildOwnDisabledGetService;
				}).toThrow('Service "ChildOwnDisabledGetService" declares its own get method and also disables the GET function');
			});
		});

		it.each([[{ generation: { isEnabled: false }, transaction: { mode: EApiFunctionTransactionMode.SUPPORTS } }], [{ generation: { isEnabled: false }, persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH }]])("refuses a disabled entry that also configures the function: %j", (entry: object) => {
			expect(() => ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.UPDATE]: entry } } as unknown as TApiServiceProperties<ServiceEntity>)(class ConfiguredService {})).toThrow('Service "ConfiguredService" disables its UPDATE function with functions.update.generation.isEnabled: false, so that entry takes no transaction or persistenceMode.');
		});

		it("does not ask a disabled PATCH update for a transaction", () => {
			expect(() => ApiService({ entity: ServiceEntity, functions: { [EApiFunctionType.UPDATE]: { generation: { isEnabled: false } } } })(class DisabledUpdateService {})).not.toThrow();
		});

		it("types a disabled entry with generation only", () => {
			const properties: Array<TApiServiceProperties<ServiceEntity>> = [
				{ entity: ServiceEntity, functions: { [EApiFunctionType.GET_LIST]: { generation: { isEnabled: false } } } },
				// @ts-expect-error A disabled entry takes no transaction.
				{ entity: ServiceEntity, functions: { [EApiFunctionType.CREATE]: { generation: { isEnabled: false }, transaction: { mode: EApiFunctionTransactionMode.SUPPORTS } } } },
				// @ts-expect-error A disabled entry takes no persistence mode.
				{ entity: ServiceEntity, functions: { [EApiFunctionType.UPDATE]: { generation: { isEnabled: false }, persistenceMode: EApiFunctionUpdatePersistenceMode.SAVE } } },
				// @ts-expect-error An enabled entry still needs its transaction.
				{ entity: ServiceEntity, functions: { [EApiFunctionType.GET]: { generation: { isEnabled: true } } } },
			];

			expect(properties).toHaveLength(4);
		});
	});
});
