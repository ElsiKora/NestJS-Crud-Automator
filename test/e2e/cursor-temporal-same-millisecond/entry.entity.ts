import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, PrimaryColumn } from "typeorm";

// Core's ledger key on a plain table without relations: (id, createdAt) with createdAt filled by now(), so one id can hold several rows of one millisecond.
@Entity({ name: "e2e_cursor_pair_entries" })
export class E2eCursorPairEntryEntity {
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
