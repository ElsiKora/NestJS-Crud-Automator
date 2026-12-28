import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiService, ApiServiceBase } from "../../../src/index";

import { E2ePageOrderItemEntity, E2ePageOrderSortedEntity } from "./entity";

@Injectable()
@ApiService({ entity: E2ePageOrderItemEntity })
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
