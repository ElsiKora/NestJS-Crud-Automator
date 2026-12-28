import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, type Relation, Unique } from "typeorm";

const TEXT_DESCRIBE = { exampleValue: "first", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[a-z0-9-]+$/", type: EApiPropertyDescribeType.STRING } as const;

@Entity("e2e_key_read_owners")
export class E2eKeyReadOwnerEntity {
	@PrimaryColumn({ length: 36, type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "id" })
	public id!: string;

	@Column({ length: 32, type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "name" })
	public name!: string;
}

@Entity("e2e_key_read_items")
@Index(["slot"], { unique: true, where: "slot <> 'free'" })
@Unique(["region", "code"])
export class E2eKeyReadItemEntity {
	@Column({ length: 32, type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "code" })
	public code!: string;

	@PrimaryColumn({ length: 36, type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "id" })
	public id!: string;

	@OneToMany(() => E2eKeyReadNoteEntity, (note: E2eKeyReadNoteEntity) => note.item, { eager: true })
	public notes!: Array<Relation<E2eKeyReadNoteEntity>>;

	@ApiPropertyDescribe({ description: "owner", type: EApiPropertyDescribeType.RELATION })
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => E2eKeyReadOwnerEntity, { eager: true, nullable: false })
	public owner!: Relation<E2eKeyReadOwnerEntity>;

	@Column({ length: 32, type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "region" })
	public region!: string;

	@Column({ length: 32, type: "varchar" })
	@ApiPropertyDescribe({ ...TEXT_DESCRIBE, description: "slot" })
	public slot!: string;
}

@Entity("e2e_key_read_notes")
export class E2eKeyReadNoteEntity {
	@PrimaryColumn({ length: 36, type: "varchar" })
	public id!: string;

	@JoinColumn({ name: "itemId" })
	@ManyToOne(() => E2eKeyReadItemEntity, (item: E2eKeyReadItemEntity) => item.notes, { nullable: false })
	public item!: Relation<E2eKeyReadItemEntity>;
}
