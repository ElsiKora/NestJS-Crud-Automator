import "reflect-metadata";

import { Column, Entity, PrimaryColumn } from "typeorm";

import { ApiPropertyDescribe, EApiPropertyDescribeType, EApiPropertyStringType } from "../../../src/index";

import { E2eRecursionGroupDTO } from "./dto";

@Entity("e2e_recursion_rules")
export class E2eRecursionRuleEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({ description: "id", exampleValue: "rule-1", format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING })
	public id!: string;

	@Column({ type: "simple-json" })
	@ApiPropertyDescribe({ dataType: E2eRecursionGroupDTO, description: "condition", type: EApiPropertyDescribeType.OBJECT } as never)
	public condition!: E2eRecursionGroupDTO;
}
