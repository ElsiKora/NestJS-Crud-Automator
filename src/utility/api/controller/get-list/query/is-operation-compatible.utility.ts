import type { EFilterOperation } from "@enum/filter";
import type { IApiControllerGetListQueryOperator, IApiControllerGetListQueryPlanFilterField } from "@interface/class/api/controller/get-list/query";

import { FILTER_OPERATOR_REGISTRY_CONSTANT } from "@constant/filter";
import { EApiPropertyDescribeType, EApiPropertyStringType } from "@enum/decorator/api";
import { EFilterOperand } from "@enum/filter";
import { ApiControllerGetListQueryGetColumnOperationRefusal } from "@utility/api/controller/get-list/query/get-column-operation-refusal.utility";

/**
 * Tells whether a GET_LIST filter field can take an operation, from its described kind and from what its column can answer.
 * A `BIGINT_STRING` property over a signed 64-bit integer column is a number that JavaScript holds as text, so it also takes the comparison operations of a number: the database compares the column as an integer.
 * Over a text column the same value would compare letter by letter, with "9" above "100000", and a computed column has no integer type of its own on SQLite, so there it stays a string.
 * @param {EFilterOperation} operation - Filter operation.
 * @param {Pick<IApiControllerGetListQueryPlanFilterField, "columnType" | "isArrayColumn" | "isNullable" | "isSignedBigIntColumn" | "metadata" | "type">} field - Filter field.
 * @returns {boolean} Whether the field can take the operation.
 */
export function ApiControllerGetListQueryIsOperationCompatible(operation: EFilterOperation, field: Pick<IApiControllerGetListQueryPlanFilterField, "columnType" | "isArrayColumn" | "isNullable" | "isSignedBigIntColumn" | "metadata" | "type">): boolean {
	const descriptor: IApiControllerGetListQueryOperator = FILTER_OPERATOR_REGISTRY_CONSTANT.OPERATORS[operation];
	const isBigIntText: boolean = field.type === EApiPropertyDescribeType.STRING && "format" in field.metadata && field.metadata.format === EApiPropertyStringType.BIGINT_STRING && field.isSignedBigIntColumn === true;
	const isKindCompatible: boolean = descriptor.kinds.includes(field.type) || (isBigIntText && descriptor.kinds.includes(EApiPropertyDescribeType.NUMBER));

	return isKindCompatible && (descriptor.operand !== EFilterOperand.NONE || field.isNullable) && ApiControllerGetListQueryGetColumnOperationRefusal(operation, { isArray: field.isArrayColumn, type: field.columnType }) === undefined;
}
