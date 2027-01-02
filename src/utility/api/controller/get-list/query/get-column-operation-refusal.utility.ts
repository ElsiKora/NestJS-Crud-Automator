import type { EFilterOperation } from "@enum/filter";

import { FILTER_COLUMN_OPERATION_CONSTANT, FILTER_OPERATOR_REGISTRY_CONSTANT } from "@constant/filter";
import { EFilterOperand } from "@enum/filter";

/**
 * Names why a column cannot answer a GET_LIST filter operation, whatever kind its property is described with.
 * A text search needs a column that stores text: a `bigint`, a `decimal` or a `uuid` travels as text, but PostgreSQL has no LIKE for it and the list would answer `500`.
 * An array column compares with a whole array, not with one of its values, so it only takes `isnull` and `notnull`.
 * A column without a known type is left to the database.
 * @param {EFilterOperation} operation - Filter operation.
 * @param {object} column - The filtered column.
 * @param {boolean} [column.isArray] - Whether the column is an array (`array: true`).
 * @param {unknown} [column.type] - Column type as declared to TypeORM.
 * @returns {string | undefined} The reason, or undefined when the column answers the operation.
 */
export function ApiControllerGetListQueryGetColumnOperationRefusal(operation: EFilterOperation, column: { isArray?: boolean; type?: unknown }): string | undefined {
	if (column.isArray === true) {
		return FILTER_OPERATOR_REGISTRY_CONSTANT.OPERATORS[operation].operand === EFilterOperand.NONE ? undefined : "its column is an array, which only takes isnull and notnull";
	}

	if (!FILTER_COLUMN_OPERATION_CONSTANT.TEXT_SEARCH_OPERATIONS.has(operation) || column.type === undefined || column.type === null) {
		return undefined;
	}

	const type: unknown = typeof column.type === "string" ? column.type.trim().toLowerCase() : column.type;

	if (FILTER_COLUMN_OPERATION_CONSTANT.TEXT_STORED_TYPES.has(type)) {
		return undefined;
	}

	return `a text search needs a text column, and its column type is "${typeof type === "function" ? type.name : String(type)}"`;
}
