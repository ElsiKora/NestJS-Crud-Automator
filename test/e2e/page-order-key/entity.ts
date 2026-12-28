import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from "typeorm";

const ID_DESCRIBE = { description: "id", exampleValue: "a", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[a-z0-9-]+$/", type: EApiPropertyDescribeType.STRING } as const;
const RANK_DESCRIBE = { description: "rank", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 100, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER } as const;

@Entity("e2e_page_order_groups")
export class E2ePageOrderGroupEntity {
	@PrimaryColumn({ length: 32, type: "varchar" })
	@ApiPropertyDescribe(ID_DESCRIBE)
	public id!: string;
}

// The eager relation makes TypeORM page the list in two statements.
@Entity("e2e_page_order_items")
export class E2ePageOrderItemEntity {
	@ApiPropertyDescribe({ description: "group", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "groupId" })
	@ManyToOne(() => E2ePageOrderGroupEntity, { eager: true, nullable: false })
	public group!: Relation<E2ePageOrderGroupEntity>;

	@PrimaryColumn({ length: 32, type: "varchar" })
	@ApiPropertyDescribe(ID_DESCRIBE)
	public id!: string;

	@Column({ type: "int" })
	@ApiPropertyDescribe(RANK_DESCRIBE)
	public rank!: number;
}

// TypeORM also takes a relation and a database column name in an entity order.
@Entity({ name: "e2e_page_order_related", orderBy: { group: "DESC" } as never })
export class E2ePageOrderRelatedEntity {
	@ApiPropertyDescribe({ description: "group", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "groupId" })
	@ManyToOne(() => E2ePageOrderGroupEntity, { eager: true, nullable: false })
	public group!: Relation<E2ePageOrderGroupEntity>;

	@PrimaryColumn({ length: 32, type: "varchar" })
	@ApiPropertyDescribe(ID_DESCRIBE)
	public id!: string;
}

@Entity({ name: "e2e_page_order_sorted", orderBy: { sort_rank: "DESC" } as never })
export class E2ePageOrderSortedEntity {
	@PrimaryColumn({ length: 32, type: "varchar" })
	@ApiPropertyDescribe(ID_DESCRIBE)
	public id!: string;

	@Column({ name: "sort_rank", type: "int" })
	@ApiPropertyDescribe(RANK_DESCRIBE)
	public rank!: number;
}
