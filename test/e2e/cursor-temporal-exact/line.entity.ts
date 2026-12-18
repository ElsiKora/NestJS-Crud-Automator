import "reflect-metadata";

import type { Relation } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDescribeType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { E2eCursorExactOrderEntity } from "./order.entity";

@Entity({ name: "e2e_cursor_exact_order_lines" })
export class E2eCursorExactOrderLineEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@JoinColumn({ name: "orderId" })
	@ManyToOne(() => E2eCursorExactOrderEntity, (order: E2eCursorExactOrderEntity): Array<E2eCursorExactOrderLineEntity> => order.lines)
	public order!: Relation<E2eCursorExactOrderEntity>;

	@Column({ type: "uuid" })
	@ApiPropertyDescribe({ description: "orderId", type: EApiPropertyDescribeType.UUID })
	public orderId!: string;
}
