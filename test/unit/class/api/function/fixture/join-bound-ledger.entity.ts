import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("join_bound_ledgers")
export class JoinBoundLedgerEntity {
	@PrimaryColumn({ collation: "C", length: 16, type: "varchar" })
	public code!: string;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@Column({ type: "varchar" })
	public state!: string;
}
