import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { Driver } from "typeorm";

import { DatabaseTypeOrmIsSubMillisecondKey } from "@utility/database/typeorm/is/sub-millisecond-key.utility";
import { describe, expect, it } from "vitest";

const driver = (type: string): Driver => ({ normalizeType: (column: { type?: unknown }): string => String(column.type), options: { type } }) as unknown as Driver;
const column = (type: string, precision?: null | number): TTypeOrmColumnMetadata => ({ precision, type }) as unknown as TTypeOrmColumnMetadata;

describe("DatabaseTypeOrmIsSubMillisecondKey", () => {
	it.each([
		["postgres", "timestamptz", undefined, true],
		["postgres", "timestamptz", null, true],
		["postgres", "timestamptz", 6, true],
		["postgres", "timestamptz", 4, true],
		["postgres", "timestamptz", 3, false],
		["postgres", "timestamptz", 0, false],
		["postgres", "timestamp", undefined, true],
		["postgres", "timestamp", 3, false],
		["cockroachdb", "timestamptz", undefined, true],
		["mysql", "datetime", undefined, false],
		["mysql", "datetime", 3, false],
		["mysql", "datetime", 6, true],
		["mariadb", "timestamp", 6, true],
		["mssql", "datetime2", undefined, true],
		["mssql", "datetimeoffset", 3, false],
		["better-sqlite3", "datetime", undefined, true],
		["sqljs", "datetime", 3, true],
		["postgres", "date", undefined, false],
		["postgres", "uuid", undefined, false],
		["better-sqlite3", "varchar", undefined, false],
	] as const)("on %s judges a %s key of precision %s as %s", (driverType, type, precision, expected) => {
		expect(DatabaseTypeOrmIsSubMillisecondKey(driver(driverType), column(type, precision))).toBe(expected);
	});
});
