import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("join_bound_transactions")
export class JoinBoundTransactionEntity {
	@PrimaryColumn({ type: "timestamptz" })
	public createdAt!: Date;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@Column({ type: "varchar" })
	public state!: string;
}
