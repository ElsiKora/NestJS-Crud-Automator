import { FILTER_COLUMN_OPERATION_CONSTANT } from "@constant/filter";
import { EFilterOperation } from "@enum/filter";
import { ApiControllerGetListQueryGetColumnOperationRefusal } from "@utility/api/controller/get-list/query/get-column-operation-refusal.utility";
import { describe, expect, it } from "vitest";

const refused = (column: { isArray?: boolean; type?: unknown }): Array<EFilterOperation> => Object.values(EFilterOperation).filter((operation: EFilterOperation): boolean => ApiControllerGetListQueryGetColumnOperationRefusal(operation, column) !== undefined);

describe("ApiControllerGetListQueryGetColumnOperationRefusal", () => {
	it.each(["bigint", " BIGINT ", "numeric", "uuid", "json", "timestamp with time zone", "bytea", "enum", "point", Number, Date, Boolean])("refuses only the text searches over %s", (type: unknown) => {
		expect(refused({ type })).toEqual(Object.values(EFilterOperation).filter((operation: EFilterOperation): boolean => FILTER_COLUMN_OPERATION_CONSTANT.TEXT_SEARCH_OPERATIONS.has(operation)));
	});

	it.each(["text", "VARCHAR", "citext", "set", "simple-array", "simple-json", "varying character", String, undefined, null])("refuses nothing over %s", (type: unknown) => {
		expect(refused({ type })).toEqual([]);
	});

	it("leaves an array column the checks for null, whatever its type", () => {
		for (const type of ["text", "bigint", undefined]) {
			expect(refused({ isArray: true, type })).toEqual(Object.values(EFilterOperation).filter((operation: EFilterOperation): boolean => operation !== EFilterOperation.ISNULL && operation !== EFilterOperation.NOTNULL));
		}
	});
});
