import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Column, Entity, PrimaryColumn } from "typeorm";

// A SQLite ledger keyed by (id, createdAt datetime), whose text another writer may store with any count of fractional digits.
@Entity({ name: "e2e_sqlite_datetime_entries" })
export class E2eSqliteDatetimeEntryEntity {
	@PrimaryColumn({ type: "datetime" })
	@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
	public createdAt!: Date;

	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "id", exampleValue: "E1", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
	public id!: string;

	@Column({ type: "datetime" })
	@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.DATE, type: EApiPropertyDescribeType.DATE })
	public postedAt!: Date;
}
