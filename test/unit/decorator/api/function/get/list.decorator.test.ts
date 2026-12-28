import type { EntityManager, FindManyOptions, Repository } from "typeorm";

import { ApiControllerGeneratedReadScopeStorage } from "@class/api/controller/generated";
import { ApiControllerGeneratedRelationCacheContract } from "@class/api/controller/generated/relation-cache-contract.class";
import { ApiFunctionTransactionScope } from "@class/api/function/transaction/scope.class";
import { ApiFunctionKeyPageLoader } from "@class/api/function/key-page-loader.class";
import { ApiSubscriberExecutor } from "@class/api/subscriber/executor.class";
import { ApiFunctionGetList } from "@decorator/api/function/get/list.decorator";
import { EApiFunctionType, EApiSubscriberOnType } from "@enum/decorator/api";
import type { IApiGetListResponseResult } from "@interface/decorator/api";
import { HttpStatus } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTransactionFixture } from "@test/unit/fixture";

class GetListEntity {
	public id?: string;
	public name?: string;
}

class GetListService {
	public constructor(public repository: Repository<GetListEntity>) {}

	@ApiFunctionGetList({ entity: GetListEntity })
	public async getList(properties: { skip?: number; take?: number; where?: Partial<GetListEntity> }): Promise<IApiGetListResponseResult<GetListEntity>> {
		void properties;

		return { count: 0, currentPage: 0, isTotalCountExact: true, items: [], totalCount: 0, totalPages: 0 };
	}
}

describe("ApiFunctionGetList", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("returns paging information for lists", async () => {
		const repository = {
			findAndCount: vi.fn(async () => [[{ id: "id-1" }], 5]),
		} as unknown as Repository<GetListEntity>;
		const service = new GetListService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		const result = await service.getList({ take: 2, skip: 2 });

		expect(result.items).toHaveLength(1);
		expect(result.totalCount).toBe(5);
		expect(result.currentPage).toBe(2);
		expect(result.totalPages).toBe(3);
		expect(result.isTotalCountExact).toBe(true);
	});

	it("reapplies generated-route criteria after a before-subscriber replaces GET_LIST options", async () => {
		const findAndCount = vi.fn(async (_options?: FindManyOptions<GetListEntity>) => [[], 0] as [Array<GetListEntity>, number]);
		const repository = {
			findAndCount,
		} as unknown as Repository<GetListEntity>;
		const findAndCountUpTo = vi.spyOn(ApiFunctionKeyPageLoader, "findAndCountUpTo").mockResolvedValue({ isTotalCountExact: true, items: [], totalCount: 0 });
		const service = new GetListService(repository);
		const request = { take: 10, where: { name: "required" } };
		const subscriberResult = Object.assign(Object.create({ cache: { id: "shared-generated-list" } }) as FindManyOptions<GetListEntity>, { take: 1, where: { name: "foreign" } });

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockResolvedValue(subscriberResult);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		await ApiControllerGeneratedReadScopeStorage.run(EApiFunctionType.GET_LIST, request, request.where, async () => await service.getList(request));

		const protectedWhere = (findAndCountUpTo.mock.calls[0]?.[1] as FindManyOptions<GetListEntity> | undefined)?.where as Record<string, unknown>;

		expect(protectedWhere.name).toMatchObject({
			_type: "and",
			_value: [
				{ _type: "equal", _value: "foreign" },
				{ _type: "equal", _value: "required" },
			],
		});
		expect(findAndCountUpTo.mock.calls[0]?.[1]?.cache).toBe(false);
		expect(Object.hasOwn(findAndCountUpTo.mock.calls[0]?.[1] ?? {}, "cache")).toBe(true);

		expect(findAndCount).not.toHaveBeenCalled();

		await service.getList({ take: 5 });

		expect(findAndCount.mock.calls[0]?.[0]?.cache).toEqual({ id: "shared-generated-list" });
		expect(findAndCount.mock.calls[0]?.[0]).toMatchObject({ take: 1, where: { name: "foreign" } });
	});

	it("stops the count of a generated-route read at the ceiling, and counts every row of a direct call made while that read runs", async () => {
		const findAndCount = vi.fn(async (_options?: FindManyOptions<GetListEntity>) => [[], 12_345] as [Array<GetListEntity>, number]);
		const findAndCountUpTo = vi.spyOn(ApiFunctionKeyPageLoader, "findAndCountUpTo").mockResolvedValue({ isTotalCountExact: false, items: [], totalCount: 10_000 });
		const repository = { findAndCount } as unknown as Repository<GetListEntity>;
		const service = new GetListService(repository);
		const request = { skip: 0, take: 30, where: { name: "required" } };

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		await ApiControllerGeneratedReadScopeStorage.run(EApiFunctionType.GET_LIST, request, request.where, async () => {
			expect(await service.getList(request)).toMatchObject({ isTotalCountExact: false, totalCount: 10_000, totalPages: 334 });
			expect(await service.getList({ take: 30 })).toMatchObject({ isTotalCountExact: true, totalCount: 12_345, totalPages: 412 });
		});

		expect(findAndCountUpTo).toHaveBeenCalledOnce();
		expect(findAndCountUpTo.mock.calls[0]?.[2]).toBe(10_000);
		expect(findAndCount).toHaveBeenCalledOnce();
	});

	it("dispatches protected GET_LIST setup failures exactly once through BEFORE_ERROR", async () => {
		const findAndCount = vi.fn(async () => [[], 0] as [Array<GetListEntity>, number]);
		const repository = { findAndCount } as unknown as Repository<GetListEntity>;
		const service = new GetListService(repository);
		const request = { take: 10, where: { name: "required" } };
		const errorSpy = vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);

		vi.spyOn(ApiControllerGeneratedRelationCacheContract, "assertSafe").mockImplementation(() => {
			throw new Error("generated GET_LIST setup failed");
		});

		await expect(ApiControllerGeneratedReadScopeStorage.run(EApiFunctionType.GET_LIST, request, request.where, async () => await service.getList(request))).rejects.toThrow("generated GET_LIST setup failed");
		expect(errorSpy).toHaveBeenCalledTimes(1);
		expect(errorSpy.mock.calls[0]?.[3]).toBe(EApiSubscriberOnType.BEFORE_ERROR);
		expect(findAndCount).not.toHaveBeenCalled();
	});

	it("uses event manager repository when provided", async () => {
		const eventRepository = {
			findAndCount: vi.fn(async () => [[{ id: "id-2" }], 2]),
		} as unknown as Repository<GetListEntity>;
		const eventManager = {
			getRepository: vi.fn(() => eventRepository),
		} as unknown as EntityManager;
		const { dataSource } = createTransactionFixture(eventManager);
		const repository = {
			findAndCount: vi.fn(async () => [[{ id: "id-1" }], 1]),
			manager: { dataSource },
		} as unknown as Repository<GetListEntity>;
		const service = new GetListService(repository);

		const before = vi.spyOn(ApiSubscriberExecutor, "executeFunctionBeforeSubscribers").mockResolvedValue(undefined);
		const after = vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		const result = await ApiFunctionTransactionScope.runWithDataSource(dataSource, { name: "getList" }, async () => await service.getList({ take: 1 }));
		const beforeContext = before.mock.calls[0]?.[3] as { DATA: { repository: Repository<GetListEntity> } } | undefined;
		const afterContext = after.mock.calls[0]?.[4] as { DATA: { repository: Repository<GetListEntity> } } | undefined;

		expect(eventManager.getRepository).toHaveBeenCalledWith(GetListEntity);
		expect(eventRepository.findAndCount).toHaveBeenCalledWith({ take: 1 });
		expect(repository.findAndCount).not.toHaveBeenCalled();
		expect(beforeContext?.DATA.repository).toBe(eventRepository);
		expect(afterContext?.DATA.repository).toBe(eventRepository);
		expect(result.items[0]).toMatchObject({ id: "id-2" });
		expect(result.totalCount).toBe(2);
	});

	it("returns currentPage 0 when no items", async () => {
		const repository = {
			findAndCount: vi.fn(async () => [[], 0]),
		} as unknown as Repository<GetListEntity>;
		const service = new GetListService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);

		const result = await service.getList({ take: 10 });

		expect(result.currentPage).toBe(0);
		expect(result.totalPages).toBe(0);
	});

	it("throws when repository is missing", async () => {
		const service = new GetListService(undefined as unknown as Repository<GetListEntity>);
		const errorSpy = vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);

		await expect(service.getList({ take: 1 })).rejects.toThrow("Repository is not available in this context");
		expect(errorSpy).toHaveBeenCalled();
	});

	it("propagates not found errors as not found responses", async () => {
		const repository = {
			findAndCount: vi.fn(async () => {
				throw { name: "EntityNotFoundError" };
			}),
		} as unknown as Repository<GetListEntity>;
		const service = new GetListService(repository);

		vi.spyOn(ApiSubscriberExecutor, "executeFunctionSubscribers").mockResolvedValue(undefined);
		vi.spyOn(ApiSubscriberExecutor, "executeFunctionErrorSubscribers").mockResolvedValue(undefined);

		await expect(service.getList({ take: 1 })).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
	});
});
