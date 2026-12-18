import { Column, Entity, PrimaryColumn } from "typeorm";

@Entity("join_bound_accounts")
export class JoinBoundAccountEntity {
	@Column({ type: "varchar" })
	public code!: string;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;
}
