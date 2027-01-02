import type { EFilterOperation } from "@enum/filter";

import { AUTHORIZATION_IAM_COLUMN_FAMILY_CONSTANT } from "@constant/class/authorization/column-family-iam.constant";
import { FILTER_COLUMN_OPERATION_CONSTANT, FILTER_OPERATOR_REGISTRY_CONSTANT } from "@constant/filter";
import { EFilterOperand } from "@enum/filter";

/**
 * Names why a column cannot answer a GET_LIST filter operation, whatever kind its property is described with.
 * A text search needs a column that stores text: a `bigint`, a `decimal` or a `uuid` travels as text, but PostgreSQL has no LIKE for it and the list would answer `500`.
 * An array column compares with a whole array, not with one of its values, and a `json` column has no equality, so both only take `isnull` and `notnull`.
 * A column whose type is not known is left to the database: one without a type, a computed column TypeScript types as `Object`, and a relation described as a scalar.
 * @param {EFilterOperation} operation - Filter operation.
 * @param {object} column - The filtered column.
 * @param {boolean} [column.isArray] - Whether the column is an array (`array: true`).
 * @param {unknown} [column.managedType] - Type TypeORM gives the column itself when none is declared, as for a creation date.
 * @param {unknown} [column.type] - Column type as declared to TypeORM.
 * @returns {string | undefined} The reason, or undefined when the column answers the operation.
 */
export function ApiControllerGetListQueryGetColumnOperationRefusal(operation: EFilterOperation, column: { isArray?: boolean; managedType?: unknown; type?: unknown }): string | undefined {
	const isValueless: boolean = FILTER_OPERATOR_REGISTRY_CONSTANT.OPERATORS[operation].operand === EFilterOperand.NONE;

	if (isValueless) {
		return undefined;
	}

	if (column.isArray === true) {
		return "its column is an array, which only takes isnull and notnull";
	}

	const declaredType: unknown = column.type ?? column.managedType;
	const type: unknown = typeof declaredType === "string" ? declaredType.trim().toLowerCase() : declaredType;
	const typeName: string = typeof type === "function" ? type.name : String(type);

	if (FILTER_COLUMN_OPERATION_CONSTANT.INCOMPARABLE_TYPES.has(type)) {
		return `its column type is "${typeName}", which only takes isnull and notnull`;
	}

	if (!FILTER_COLUMN_OPERATION_CONSTANT.TEXT_SEARCH_OPERATIONS.has(operation) || FILTER_COLUMN_OPERATION_CONSTANT.TEXT_STORED_TYPES.has(type) || !isKnownType(type)) {
		return undefined;
	}

	return `a text search needs a text column, and its column type is "${typeName}"`;
}

/**
 * Tells whether a type names how the database stores the column.
 * @param {unknown} type - Lower-case column type, or the property type TypeORM takes when none is declared.
 * @returns {boolean} False for no type, a property type such as `Object`, and the relation kind of a relation property.
 * @private
 */
function isKnownType(type: unknown): boolean {
	return typeof type === "string" ? !FILTER_COLUMN_OPERATION_CONSTANT.RELATION_TYPES.has(type) : AUTHORIZATION_IAM_COLUMN_FAMILY_CONSTANT.TYPES.has(type) && type !== Array;
}
