import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from "typeorm";

import { JoinBoundAccountEntity } from "./join-bound-account.entity";
import { JoinBoundTransactionEntity } from "./join-bound-transaction.entity";

@Entity("join_bound_entries")
export class JoinBoundEntryEntity {
	// One join column: the database prunes by its own equality, so nothing ties it.
	@ManyToOne(() => JoinBoundAccountEntity)
	@JoinColumn({ name: "accountId" })
	public account?: Relation<JoinBoundAccountEntity>;

	@Column({ nullable: true, type: "uuid" })
	public accountId?: string;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	// The same pair of columns, with no property of the row for them, so no where can bound them.
	@ManyToOne(() => JoinBoundTransactionEntity)
	@JoinColumn([
		{ name: "mirrorId", referencedColumnName: "id" },
		{ name: "mirrorCreatedAt", referencedColumnName: "createdAt" },
	])
	public mirror?: Relation<JoinBoundTransactionEntity>;

	@ManyToOne(() => JoinBoundTransactionEntity)
	@JoinColumn([
		{ name: "transactionId", referencedColumnName: "id" },
		{ name: "transactionCreatedAt", referencedColumnName: "createdAt" },
	])
	public transaction?: Relation<JoinBoundTransactionEntity>;

	@Column({ nullable: true, type: "timestamptz" })
	public transactionCreatedAt?: Date;

	@Column({ nullable: true, type: "uuid" })
	public transactionId?: string;
}
