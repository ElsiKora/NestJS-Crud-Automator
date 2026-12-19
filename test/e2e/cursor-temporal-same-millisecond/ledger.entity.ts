import "reflect-metadata";

import type { Relation } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { E2eCursorPairAccountEntity } from "./account.entity";

// Core's ledger range-partitioned by UTC day; the eager relation pages it in two steps.
@Entity({ name: "e2e_cursor_pair_ledger", synchronize: false })
export class E2eCursorPairLedgerEntity {
	@JoinColumn({ name: "accountId" })
	@ManyToOne(() => E2eCursorPairAccountEntity, { eager: true })
	public account!: Relation<E2eCursorPairAccountEntity>;

	@Column({ type: "uuid" })
	@ApiPropertyDescribe({ description: "accountId", type: EApiPropertyDescribeType.UUID })
	public accountId!: string;

	@PrimaryColumn({ type: "timestamptz" })
	@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
	public createdAt!: Date;

	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	// Names the row in a response, which publishes createdAt by its millisecond.
	@Column({ type: "varchar" })
	@ApiPropertyDescribe({ description: "name", exampleValue: "A", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
	public name!: string;
}
