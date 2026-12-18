import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType } from "../../../src/index";
import { Column, Entity, PrimaryColumn } from "typeorm";

// A microsecond timestamp without time zone: AT TIME ZONE 'UTC' would read it in the session zone, so no cursor may order by it.
@Entity({ name: "e2e_cursor_exact_zoneless" })
export class E2eCursorExactZonelessEntity {
	@Column({ precision: 6, type: "timestamp" })
	@ApiPropertyDescribe({ format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE })
	public createdAt!: Date;

	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;
}
