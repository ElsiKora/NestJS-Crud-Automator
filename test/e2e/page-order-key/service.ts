import type { FindManyOptions, Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiFunctionSubscriber, ApiFunctionSubscriberBase, ApiService, ApiServiceBase, ApiServiceObservable } from "../../../src/index";

import { E2ePageOrderItemEntity, E2ePageOrderRelatedEntity, E2ePageOrderSortedEntity } from "./entity";

@Injectable()
@ApiService({ entity: E2ePageOrderItemEntity })
@ApiServiceObservable()
export class E2ePageOrderItemService extends ApiServiceBase<E2ePageOrderItemEntity> {
	@InjectRepository(E2ePageOrderItemEntity)
	public readonly repository!: Repository<E2ePageOrderItemEntity>;
}

@Injectable()
@ApiService({ entity: E2ePageOrderSortedEntity })
export class E2ePageOrderSortedService extends ApiServiceBase<E2ePageOrderSortedEntity> {
	@InjectRepository(E2ePageOrderSortedEntity)
	public readonly repository!: Repository<E2ePageOrderSortedEntity>;
}

@Injectable()
@ApiService({ entity: E2ePageOrderRelatedEntity })
export class E2ePageOrderRelatedService extends ApiServiceBase<E2ePageOrderRelatedEntity> {
	@InjectRepository(E2ePageOrderRelatedEntity)
	public readonly repository!: Repository<E2ePageOrderRelatedEntity>;
}

// Sets an order of its own only when the request names none.
@Injectable()
@ApiFunctionSubscriber({ entity: E2ePageOrderItemEntity })
export class E2ePageOrderSubscriber extends ApiFunctionSubscriberBase<E2ePageOrderItemEntity> {
	public static isActive: boolean = false;

	public onBeforeGetList(context: { result: FindManyOptions<E2ePageOrderItemEntity> }): FindManyOptions<E2ePageOrderItemEntity> | undefined {
		return E2ePageOrderSubscriber.isActive && !context.result.order ? { ...context.result, order: { rank: "DESC" } } : undefined;
	}
}
