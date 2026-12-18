import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDescribeType } from "../../../src/index";
import { Entity, PrimaryColumn } from "typeorm";

@Entity({ name: "e2e_cursor_exact_accounts" })
export class E2eCursorExactAccountEntity {
	@PrimaryColumn({ type: "uuid" })
	@ApiPropertyDescribe({ description: "id", type: EApiPropertyDescribeType.UUID })
	public id!: string;
}
