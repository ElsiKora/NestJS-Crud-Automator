import type { Relation } from "typeorm";

import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

@Entity({ name: "key_page_row_lock_operators" })
export class KeyPageRowLockOperatorEntity {
	@PrimaryColumn({ length: 36, type: "varchar" })
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	public name!: string;

	@Column({ type: "integer" })
	public rank!: number;
}

@Entity({ name: "key_page_row_lock_documents" })
export class KeyPageRowLockDocumentEntity {
	@PrimaryColumn({ length: 36, type: "varchar" })
	public id!: string;

	@JoinColumn({ name: "operatorId" })
	@ManyToOne(() => KeyPageRowLockOperatorEntity, { nullable: true })
	public operator?: null | Relation<KeyPageRowLockOperatorEntity>;
}
