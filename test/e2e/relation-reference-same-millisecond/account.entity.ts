import "reflect-metadata";

import { ApiPropertyDescribe, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";
import { Entity, PrimaryColumn } from "typeorm";

@Entity({ name: "e2e_reference_ms_accounts" })
export class E2eReferenceMsAccountEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "id", exampleValue: "A1", format: EApiPropertyStringType.STRING, maxLength: 8, minLength: 1, pattern: "/^[A-Z0-9]+$/", type: EApiPropertyDescribeType.STRING })
	public id!: string;
}
