import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiService, ApiServiceBase } from "../../../src/index";

import { E2eSqliteDatetimeEntryEntity } from "./entry.entity";

@Injectable()
@ApiService({ entity: E2eSqliteDatetimeEntryEntity })
export class E2eSqliteDatetimeEntryService extends ApiServiceBase<E2eSqliteDatetimeEntryEntity> {
	@InjectRepository(E2eSqliteDatetimeEntryEntity)
	public readonly repository!: Repository<E2eSqliteDatetimeEntryEntity>;
}
