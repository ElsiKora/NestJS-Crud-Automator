import { Column, DeleteDateColumn, Entity, PrimaryColumn } from "typeorm";

@Entity("join_bound_archived_transactions")
export class JoinBoundArchivedTransactionEntity {
	@PrimaryColumn({ type: "timestamptz" })
	public createdAt!: Date;

	@DeleteDateColumn({ type: "timestamptz" })
	public deletedAt!: Date | null;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@Column({ type: "varchar" })
	public state!: string;
}
