import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";

import { ApiService, ApiServiceBase, ApiServiceObservable } from "../../../src/index";

import { E2eCursorExactEntryEntity } from "./entry.entity";
import { E2eCursorExactLedgerEntity } from "./ledger.entity";
import { E2eCursorExactOrderEntity } from "./order.entity";
import { E2eCursorExactStampEntity } from "./stamp.entity";
import { E2eCursorExactZonelessEntity } from "./zoneless.entity";

// Observable, so its function subscriber runs on the getMany of every entries route.
@Injectable()
@ApiService({ entity: E2eCursorExactEntryEntity })
@ApiServiceObservable()
export class E2eCursorExactEntryService extends ApiServiceBase<E2eCursorExactEntryEntity> {
	@InjectRepository(E2eCursorExactEntryEntity)
	public readonly repository!: Repository<E2eCursorExactEntryEntity>;
}

@Injectable()
@ApiService({ entity: E2eCursorExactLedgerEntity })
export class E2eCursorExactLedgerService extends ApiServiceBase<E2eCursorExactLedgerEntity> {
	@InjectRepository(E2eCursorExactLedgerEntity)
	public readonly repository!: Repository<E2eCursorExactLedgerEntity>;
}

@Injectable()
@ApiService({ entity: E2eCursorExactOrderEntity })
export class E2eCursorExactOrderService extends ApiServiceBase<E2eCursorExactOrderEntity> {
	@InjectRepository(E2eCursorExactOrderEntity)
	public readonly repository!: Repository<E2eCursorExactOrderEntity>;
}

@Injectable()
@ApiService({ entity: E2eCursorExactStampEntity })
export class E2eCursorExactStampService extends ApiServiceBase<E2eCursorExactStampEntity> {
	@InjectRepository(E2eCursorExactStampEntity)
	public readonly repository!: Repository<E2eCursorExactStampEntity>;
}

@Injectable()
@ApiService({ entity: E2eCursorExactZonelessEntity })
export class E2eCursorExactZonelessService extends ApiServiceBase<E2eCursorExactZonelessEntity> {
	@InjectRepository(E2eCursorExactZonelessEntity)
	public readonly repository!: Repository<E2eCursorExactZonelessEntity>;
}
