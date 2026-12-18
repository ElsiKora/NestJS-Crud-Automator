import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType } from "../../../src/index";
import { ChildEntity, Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn, type Relation, TableInheritance } from "typeorm";

const CODE_DESCRIBE = {
	description: "code",
	exampleValue: "code",
	format: EApiPropertyStringType.STRING,
	maxLength: 32,
	minLength: 1,
	pattern: "/^[a-z-]+$/",
	type: EApiPropertyDescribeType.STRING,
} as const;

@Entity("e2e_join_reference_targets")
export class E2eJoinReferenceTargetEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@Column({ type: "varchar", unique: true })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;
}

@Entity("e2e_join_reference_pairs")
export class E2eJoinReferencePairEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(CODE_DESCRIBE)
	public code!: string;

	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ ...CODE_DESCRIBE, description: "region" })
	public region!: string;
}

// A single-table hierarchy: a join to one subtype reads only the rows of that subtype.
@Entity("e2e_join_reference_assets")
@TableInheritance({ column: { name: "kind", type: "varchar" } })
export class E2eJoinReferenceAssetEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;
}

@ChildEntity("image")
export class E2eJoinReferenceImageEntity extends E2eJoinReferenceAssetEntity {}

@ChildEntity("video")
export class E2eJoinReferenceVideoEntity extends E2eJoinReferenceAssetEntity {}

@Entity("e2e_join_reference_rows")
export class E2eJoinReferenceRowEntity {
	@PrimaryGeneratedColumn("uuid")
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;

	@ApiPropertyDescribe({ description: "image", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => E2eJoinReferenceImageEntity, { createForeignKeyConstraints: false, nullable: true })
	@JoinColumn({ name: "imageId" })
	public image?: Relation<E2eJoinReferenceImageEntity> | null;

	@Column({ type: "int" })
	@ApiPropertyDescribe({ description: "rank", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 100, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER })
	public rank!: number;

	// No foreign key, so a row may name a target that does not exist, as a partitioned table without one can.
	@ApiPropertyDescribe({ description: "target", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => E2eJoinReferenceTargetEntity, { createForeignKeyConstraints: false, nullable: true })
	@JoinColumn({ name: "targetId" })
	public target?: Relation<E2eJoinReferenceTargetEntity> | null;

	@ApiPropertyDescribe({ description: "pair", type: EApiPropertyDescribeType.RELATION })
	@ManyToOne(() => E2eJoinReferencePairEntity, { createForeignKeyConstraints: false, nullable: true })
	@JoinColumn([
		{ name: "pairCode", referencedColumnName: "code" },
		{ name: "pairRegion", referencedColumnName: "region" },
	])
	public pair?: Relation<E2eJoinReferencePairEntity> | null;
}
