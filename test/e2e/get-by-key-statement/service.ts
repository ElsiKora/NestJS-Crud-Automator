import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiService, ApiServiceBase } from "../../../src/index";

import { E2eKeyReadItemEntity } from "./entity";

@Injectable()
@ApiService({ entity: E2eKeyReadItemEntity })
export class E2eKeyReadItemService extends ApiServiceBase<E2eKeyReadItemEntity> {
	@InjectRepository(E2eKeyReadItemEntity)
	public readonly repository!: Repository<E2eKeyReadItemEntity>;
}
