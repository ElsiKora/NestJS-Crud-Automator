import "reflect-metadata";

import type { Relation } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryColumn } from "typeorm";

import { E2eCursorExactAccountEntity } from "./account.entity";
import { E2eCursorExactOrderLineEntity } from "./line.entity";

// An eager relation plus a joined to-many relation: TypeORM pages such a read with take in two statements.
@Entity({ name: "e2e_cursor_exact_orders" })
export class E2eCursorExactOrderEntity {
	@JoinColumn({ name: "accountId" })
	@ManyToOne(() => E2eCursorExactAccountEntity, { eager: true })
	public account!: Relation<E2eCursorExactAccountEntity>;

	@Column({ type: "uuid" })
	@ApiPropertyDescribe({ description: "accountId", type: EApiPropertyDescribeType.UUID })
	public accountId!: string;

	@Column({ precision: 6, type: "timestamptz" })
	@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
	public createdAt!: Date;

	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@OneToMany(() => E2eCursorExactOrderLineEntity, (line: E2eCursorExactOrderLineEntity): E2eCursorExactOrderEntity => line.order)
	public lines!: Relation<Array<E2eCursorExactOrderLineEntity>>;
}
