import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from "typeorm";

import { JoinBoundArchivedTransactionEntity } from "./join-bound-archived-transaction.entity";
import { JoinBoundTransactionEntity } from "./join-bound-transaction.entity";

@Entity("join_bound_required_entries")
export class JoinBoundRequiredEntryEntity {
	// Required too, but its target has a delete date, so TypeORM joins it with LEFT unless the read includes deleted rows.
	@ManyToOne(() => JoinBoundArchivedTransactionEntity, { nullable: false })
	@JoinColumn([
		{ name: "archivedId", referencedColumnName: "id" },
		{ name: "archivedCreatedAt", referencedColumnName: "createdAt" },
	])
	public archived!: Relation<JoinBoundArchivedTransactionEntity>;

	@Column({ type: "timestamptz" })
	public archivedCreatedAt!: Date;

	@Column({ type: "uuid" })
	public archivedId!: string;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	// TypeORM joins a required relation with INNER.
	@ManyToOne(() => JoinBoundTransactionEntity, { nullable: false })
	@JoinColumn([
		{ name: "transactionId", referencedColumnName: "id" },
		{ name: "transactionCreatedAt", referencedColumnName: "createdAt" },
	])
	public transaction!: Relation<JoinBoundTransactionEntity>;

	@Column({ type: "timestamptz" })
	public transactionCreatedAt!: Date;

	@Column({ type: "uuid" })
	public transactionId!: string;
}
