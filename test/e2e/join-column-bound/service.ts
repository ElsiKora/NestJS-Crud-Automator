import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiService, ApiServiceBase } from "../../../src/index";

import { E2ePartitionEntryEntity } from "./entity";

@Injectable()
@ApiService({ entity: E2ePartitionEntryEntity })
export class E2ePartitionEntryService extends ApiServiceBase<E2ePartitionEntryEntity> {
	@InjectRepository(E2ePartitionEntryEntity)
	public readonly repository!: Repository<E2ePartitionEntryEntity>;
}
