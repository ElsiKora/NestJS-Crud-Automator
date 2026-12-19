import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { DataSource, Driver } from "typeorm";

import { DatabaseTypeOrmHydrateUtcDatetime } from "@utility/database/typeorm/hydrate-utc-datetime.utility";
import { describe, expect, it } from "vitest";

type TPrepared = { column: TTypeOrmColumnMetadata; value: unknown };

const DATETIME_COLUMN: TTypeOrmColumnMetadata = { type: "datetime" } as TTypeOrmColumnMetadata;
const DATE_TYPED_COLUMN: TTypeOrmColumnMetadata = { type: Date } as unknown as TTypeOrmColumnMetadata;
const TEXT_COLUMN: TTypeOrmColumnMetadata = { type: "varchar" } as TTypeOrmColumnMetadata;

const createDataSource = (type: string): { calls: Array<TPrepared>; dataSource: DataSource; driver: Driver } => {
	const calls: Array<TPrepared> = [];
	const driver: Driver = {
		prepareHydratedValue: (value: unknown, column: TTypeOrmColumnMetadata): unknown => {
			calls.push({ column, value });

			return value;
		},
	} as unknown as Driver;

	return { calls, dataSource: { driver, options: { type } } as unknown as DataSource, driver };
};

describe("DatabaseTypeOrmHydrateUtcDatetime", () => {
	it.each([
		["2026-01-01 12:00:07.2", "2026-01-01T12:00:07.2Z"],
		["2026-01-01 12:00:07.200", "2026-01-01T12:00:07.200Z"],
		["2026-01-01 12:00:07.200100", "2026-01-01T12:00:07.200100Z"],
		["2026-01-01T12:00:07.200999999", "2026-01-01T12:00:07.200999999Z"],
	])("hands TypeORM zoneless SQLite text %s as UTC text %s", (stored: string, hydrated: string) => {
		const { calls, dataSource, driver } = createDataSource("better-sqlite3");

		DatabaseTypeOrmHydrateUtcDatetime(dataSource);

		expect(driver.prepareHydratedValue(stored, DATETIME_COLUMN)).toBe(hydrated);
		expect(driver.prepareHydratedValue(stored, DATE_TYPED_COLUMN)).toBe(hydrated);
		expect(calls.map(({ value }: TPrepared): unknown => value)).toEqual([hydrated, hydrated]);
	});

	it.each(["2026-01-01 12:00:07", "2026-01-01 12:00", "2026-01-01T12:00:07.200Z", "2026-01-01 12:00:07.200+03:00", "2026-01-01", "not a date"])("keeps text %s that has no fractional second or carries a zone", (stored: string) => {
		const { dataSource, driver } = createDataSource("sqljs");

		DatabaseTypeOrmHydrateUtcDatetime(dataSource);

		expect(driver.prepareHydratedValue(stored, DATETIME_COLUMN)).toBe(stored);
	});

	it("keeps other column types and values that are not text", () => {
		const { dataSource, driver } = createDataSource("better-sqlite3");
		const instant: Date = new Date("2026-01-01T12:00:07.200Z");

		DatabaseTypeOrmHydrateUtcDatetime(dataSource);

		expect(driver.prepareHydratedValue("2026-01-01 12:00:07.200100", TEXT_COLUMN)).toBe("2026-01-01 12:00:07.200100");
		expect(driver.prepareHydratedValue(instant, DATETIME_COLUMN)).toBe(instant);
		expect(driver.prepareHydratedValue(null, DATETIME_COLUMN)).toBeNull();
	});

	it.each(["postgres", "mysql", "mssql"])("leaves the %s driver as it is", (type: string) => {
		const { dataSource, driver } = createDataSource(type);
		const original: Driver["prepareHydratedValue"] = driver.prepareHydratedValue;

		DatabaseTypeOrmHydrateUtcDatetime(dataSource);

		expect(driver.prepareHydratedValue).toBe(original);
	});

	it("installs once per driver", () => {
		const { calls, dataSource, driver } = createDataSource("better-sqlite3");

		DatabaseTypeOrmHydrateUtcDatetime(dataSource);
		const installed: Driver["prepareHydratedValue"] = driver.prepareHydratedValue;
		DatabaseTypeOrmHydrateUtcDatetime(dataSource);

		expect(driver.prepareHydratedValue).toBe(installed);
		driver.prepareHydratedValue("2026-01-01 12:00:07.2001", DATETIME_COLUMN);
		expect(calls).toEqual([{ column: DATETIME_COLUMN, value: "2026-01-01T12:00:07.2001Z" }]);
	});

	it("ignores a data source without a driver", () => {
		expect(() => DatabaseTypeOrmHydrateUtcDatetime({ options: { type: "better-sqlite3" } } as unknown as DataSource)).not.toThrow();
	});
});
