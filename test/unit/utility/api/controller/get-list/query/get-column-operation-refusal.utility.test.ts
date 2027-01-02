import { FILTER_COLUMN_OPERATION_CONSTANT } from "@constant/filter";
import { EFilterOperation } from "@enum/filter";
import { ApiControllerGetListQueryGetColumnOperationRefusal } from "@utility/api/controller/get-list/query/get-column-operation-refusal.utility";
import { describe, expect, it } from "vitest";

const refused = (column: { isArray?: boolean; managedType?: unknown; type?: unknown }): Array<EFilterOperation> => Object.values(EFilterOperation).filter((operation: EFilterOperation): boolean => ApiControllerGetListQueryGetColumnOperationRefusal(operation, column) !== undefined);

describe("ApiControllerGetListQueryGetColumnOperationRefusal", () => {
	it.each(["bigint", " BIGINT ", "numeric", "uuid", "jsonb", "timestamp with time zone", "bytea", "enum", "point", Number, Date, Boolean])("refuses only the text searches over %s", (type: unknown) => {
		expect(refused({ type })).toEqual(Object.values(EFilterOperation).filter((operation: EFilterOperation): boolean => FILTER_COLUMN_OPERATION_CONSTANT.TEXT_SEARCH_OPERATIONS.has(operation)));
	});

	it.each(["text", "VARCHAR", "citext", "set", "simple-array", "simple-json", "varying character", String, undefined, null, Object, Array, class Money {}, "many-to-one", "one-to-one"])("refuses nothing over %s", (type: unknown) => {
		expect(refused({ type })).toEqual([]);
	});

	it("reads the type TypeORM gives a column when none is declared", () => {
		expect(refused({ managedType: Date })).toEqual(refused({ type: "timestamptz" }));
		expect(refused({ managedType: Date, type: "varchar" })).toEqual([]);
	});

	it.each(["json", "JSON", "xml", "jsonpath", "polygon"])("leaves a %s column the checks for null, since it has no equality", (type: string) => {
		expect(refused({ type })).toEqual(refused({ isArray: true }));
	});

	it("leaves an array column the checks for null, whatever its type", () => {
		for (const type of ["text", "bigint", undefined]) {
			expect(refused({ isArray: true, type })).toEqual(Object.values(EFilterOperation).filter((operation: EFilterOperation): boolean => operation !== EFilterOperation.ISNULL && operation !== EFilterOperation.NOTNULL));
		}
	});
});
