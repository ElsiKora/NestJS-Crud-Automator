import type { Relation } from "typeorm";

import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { KeyPageAccountEntity } from "./key-page-account.entity";

// A plain uuid entity one to-one step away from an account, so an order can pass two to-one relations.
@Entity({ name: "key_page_micro_branches" })
export class KeyPageMicroBranchEntity {
	@JoinColumn({ name: "accountId" })
	@ManyToOne(() => KeyPageAccountEntity)
	public account?: Relation<KeyPageAccountEntity>;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;
}
