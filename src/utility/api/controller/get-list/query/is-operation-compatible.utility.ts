import type { EFilterOperation } from "@enum/filter";
import type { IApiControllerGetListQueryOperator, IApiControllerGetListQueryPlanFilterField } from "@interface/class/api/controller/get-list/query";

import { FILTER_OPERATOR_REGISTRY_CONSTANT } from "@constant/filter";
import { EApiPropertyDescribeType, EApiPropertyStringType } from "@enum/decorator/api";
import { EFilterOperand } from "@enum/filter";
import { IsBigIntColumnType } from "@utility/is/bigint-column-type.utility";

/**
 * Tells whether a GET_LIST filter field can take an operation, from its described kind.
 * A `BIGINT_STRING` property over a signed 64-bit integer column is a number that JavaScript holds as text, so it also takes the comparison operations of a number: the database compares the column as an integer.
 * Over any other column the same text would compare letter by letter, with "9" above "100000", so there it stays a string.
 * @param {EFilterOperation} operation - Filter operation.
 * @param {Pick<IApiControllerGetListQueryPlanFilterField, "columnType" | "isNullable" | "metadata" | "type">} field - Filter field with the type of its column.
 * @returns {boolean} Whether the field can take the operation.
 */
export function ApiControllerGetListQueryIsOperationCompatible(operation: EFilterOperation, field: Pick<IApiControllerGetListQueryPlanFilterField, "columnType" | "isNullable" | "metadata" | "type">): boolean {
	const descriptor: IApiControllerGetListQueryOperator = FILTER_OPERATOR_REGISTRY_CONSTANT.OPERATORS[operation];
	const isBigIntText: boolean = field.type === EApiPropertyDescribeType.STRING && "format" in field.metadata && field.metadata.format === EApiPropertyStringType.BIGINT_STRING && IsBigIntColumnType(field.columnType);
	const isKindCompatible: boolean = descriptor.kinds.includes(field.type) || (isBigIntText && descriptor.kinds.includes(EApiPropertyDescribeType.NUMBER));

	return isKindCompatible && (descriptor.operand !== EFilterOperand.NONE || field.isNullable);
}
