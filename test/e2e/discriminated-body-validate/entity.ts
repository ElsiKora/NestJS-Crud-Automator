import { ApiPropertyDescribe, EApiPropertyDescribeType } from "../../../src/index";

export class E2eValidateBodyEntity {
	@ApiPropertyDescribe({ description: "validateBodyId", type: EApiPropertyDescribeType.UUID })
	public id!: string;
}
