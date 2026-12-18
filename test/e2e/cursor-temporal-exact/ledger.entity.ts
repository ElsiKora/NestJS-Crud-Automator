import "reflect-metadata";

import type { Relation } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { E2eCursorExactAccountEntity } from "./account.entity";

// A table range-partitioned by UTC day, whose primary key carries the microsecond partition key; the eager relation pages it in two steps.
@Entity({ name: "e2e_cursor_exact_ledger", synchronize: false })
export class E2eCursorExactLedgerEntity {
	@JoinColumn({ name: "accountId" })
	@ManyToOne(() => E2eCursorExactAccountEntity, { eager: true })
	public account!: Relation<E2eCursorExactAccountEntity>;

	@Column({ type: "uuid" })
	@ApiPropertyDescribe({ description: "accountId", type: EApiPropertyDescribeType.UUID })
	public accountId!: string;

	@PrimaryColumn({ precision: 6, type: "timestamptz" })
	@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
	public createdAt!: Date;

	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;
}
