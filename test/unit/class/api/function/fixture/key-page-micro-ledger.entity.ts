import type { Relation } from "typeorm";

import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { KeyPageMicroHolderEntity } from "./key-page-micro-holder.entity";

// A Core-style ledger: its key holds a timestamptz without precision, which PostgreSQL stores to the microsecond.
@Entity({ name: "key_page_micro_ledgers" })
export class KeyPageMicroLedgerEntity {
	@PrimaryColumn({ type: "timestamptz" })
	public createdAt!: Date;

	@JoinColumn({ name: "holderId" })
	@ManyToOne(() => KeyPageMicroHolderEntity, (holder: KeyPageMicroHolderEntity) => holder.ledgers, { createForeignKeyConstraints: false })
	public holder?: Relation<KeyPageMicroHolderEntity>;

	@Column({ type: "uuid" })
	public holderId!: string;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;
}
