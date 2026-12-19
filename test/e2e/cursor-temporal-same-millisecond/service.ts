import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiService, ApiServiceBase } from "../../../src/index";

import { E2eCursorPairEntryEntity } from "./entry.entity";
import { E2eCursorPairLedgerEntity } from "./ledger.entity";

@Injectable()
@ApiService({ entity: E2eCursorPairEntryEntity })
export class E2eCursorPairEntryService extends ApiServiceBase<E2eCursorPairEntryEntity> {
	@InjectRepository(E2eCursorPairEntryEntity)
	public readonly repository!: Repository<E2eCursorPairEntryEntity>;
}

@Injectable()
@ApiService({ entity: E2eCursorPairLedgerEntity })
export class E2eCursorPairLedgerService extends ApiServiceBase<E2eCursorPairLedgerEntity> {
	@InjectRepository(E2eCursorPairLedgerEntity)
	public readonly repository!: Repository<E2eCursorPairLedgerEntity>;
}
