import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiService, ApiServiceBase } from "../../../src/index";

import { E2eJoinReferenceRowEntity } from "./entity";

@Injectable()
@ApiService({ entity: E2eJoinReferenceRowEntity })
export class E2eJoinReferenceRowService extends ApiServiceBase<E2eJoinReferenceRowEntity> {
	@InjectRepository(E2eJoinReferenceRowEntity)
	public readonly repository!: Repository<E2eJoinReferenceRowEntity>;
}
