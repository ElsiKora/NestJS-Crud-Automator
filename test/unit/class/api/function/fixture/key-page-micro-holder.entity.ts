import type { Relation } from "typeorm";

import { Entity, OneToMany, PrimaryColumn } from "typeorm";

import { KeyPageMicroLedgerEntity } from "./key-page-micro-ledger.entity";

@Entity({ name: "key_page_micro_holders" })
export class KeyPageMicroHolderEntity {
	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@OneToMany(() => KeyPageMicroLedgerEntity, (ledger: KeyPageMicroLedgerEntity) => ledger.holder)
	public ledgers!: Relation<Array<KeyPageMicroLedgerEntity>>;
}
