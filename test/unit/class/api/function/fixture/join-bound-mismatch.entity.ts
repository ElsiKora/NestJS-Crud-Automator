import type { ValueTransformer } from "typeorm";

import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from "typeorm";

import { JoinBoundLedgerEntity } from "./join-bound-ledger.entity";
import { JoinBoundTransactionEntity } from "./join-bound-transaction.entity";

const IDENTITY: ValueTransformer = { from: (value: unknown): unknown => value, to: (value: unknown): unknown => value };

// Join columns that store a value otherwise than the column they reference, each next to one that stores it the same way.
@Entity("join_bound_mismatches")
export class JoinBoundMismatchEntity {
	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@ManyToOne(() => JoinBoundLedgerEntity)
	@JoinColumn([
		{ name: "ledgerId", referencedColumnName: "id" },
		{ name: "ledgerCode", referencedColumnName: "code" },
	])
	public ledger?: Relation<JoinBoundLedgerEntity>;

	// Another collation orders text otherwise, so a range on it says nothing of the ledger's own order.
	@Column({ collation: "en_US", length: 16, nullable: true, type: "varchar" })
	public ledgerCode?: string;

	@Column({ nullable: true, type: "uuid" })
	public ledgerId?: string;

	@ManyToOne(() => JoinBoundLedgerEntity)
	@JoinColumn([
		{ name: "longLedgerId", referencedColumnName: "id" },
		{ name: "longLedgerCode", referencedColumnName: "code" },
	])
	public longLedger?: Relation<JoinBoundLedgerEntity>;

	@Column({ collation: "C", length: 32, nullable: true, type: "varchar" })
	public longLedgerCode?: string;

	@Column({ nullable: true, type: "uuid" })
	public longLedgerId?: string;

	@ManyToOne(() => JoinBoundLedgerEntity)
	@JoinColumn([
		{ name: "sameLedgerId", referencedColumnName: "id" },
		{ name: "sameLedgerCode", referencedColumnName: "code" },
	])
	public sameLedger?: Relation<JoinBoundLedgerEntity>;

	@Column({ collation: "C", length: 16, nullable: true, type: "varchar" })
	public sameLedgerCode?: string;

	@Column({ nullable: true, type: "uuid" })
	public sameLedgerId?: string;

	@ManyToOne(() => JoinBoundTransactionEntity)
	@JoinColumn([
		{ name: "transformedId", referencedColumnName: "id" },
		{ name: "transformedCreatedAt", referencedColumnName: "createdAt" },
	])
	public transformed?: Relation<JoinBoundTransactionEntity>;

	@Column({ nullable: true, transformer: IDENTITY, type: "timestamptz" })
	public transformedCreatedAt?: Date;

	@Column({ nullable: true, type: "uuid" })
	public transformedId?: string;
}
