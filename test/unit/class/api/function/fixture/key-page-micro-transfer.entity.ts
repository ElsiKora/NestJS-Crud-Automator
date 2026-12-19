import type { Relation } from "typeorm";

import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { KeyPageAccountEntity } from "./key-page-account.entity";
import { KeyPageMicroBranchEntity } from "./key-page-micro-branch.entity";
import { KeyPageMicroHolderEntity } from "./key-page-micro-holder.entity";

// A Core-style microsecond-key ledger with an eager nullable reference, a required reference TypeORM joins inner, and a reference two to-one steps deep.
@Entity({ name: "key_page_micro_transfers" })
export class KeyPageMicroTransferEntity {
	@JoinColumn({ name: "accountId" })
	@ManyToOne(() => KeyPageAccountEntity, { nullable: false })
	public account!: Relation<KeyPageAccountEntity>;

	@JoinColumn({ name: "branchId" })
	@ManyToOne(() => KeyPageMicroBranchEntity)
	public branch?: Relation<KeyPageMicroBranchEntity>;

	@PrimaryColumn({ type: "timestamptz" })
	public createdAt!: Date;

	@JoinColumn({ name: "holderId" })
	@ManyToOne(() => KeyPageMicroHolderEntity, { eager: true })
	public holder?: Relation<KeyPageMicroHolderEntity>;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;
}
