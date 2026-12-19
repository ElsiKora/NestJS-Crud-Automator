import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { DataSource, Driver } from "typeorm";

import { DATABASE_DRIVER_TYPE_CONSTANT } from "@constant/database-driver-type.constant";

// UTC wall-clock text without a zone and with a fractional second of any length, with a space or a T between date and time.
const ZONELESS_FRACTION_PATTERN: RegExp = /^(?<date>\d{4}-\d{2}-\d{2})[ T](?<time>\d{2}:\d{2}:\d{2}\.\d+)$/u;

// Drivers whose hydration already reads such text as UTC.
const HYDRATING_DRIVERS: WeakSet<Driver> = new WeakSet<Driver>();

/**
 * Makes a SQLite-family data source hydrate `datetime` text with any count of fractional digits as UTC, the zone TypeORM writes it in.
 * TypeORM stores a `Date` in a SQLite `datetime` column as UTC text `YYYY-MM-DD HH:MM:SS.SSS` and reads text back as UTC only when it has no fractional second or exactly three digits; other text, such as six digits another writer stores, it reads in the process's local zone.
 * The data source's driver then hands TypeORM such text as `YYYY-MM-DDTHH:MM:SS.<digits>Z`, so every count of digits hydrates as the same UTC instant, truncated to the millisecond a `Date` holds.
 * Text with a zone or an offset, and every other driver and column type, hydrate as TypeORM hydrates them. Installing twice on one driver changes nothing.
 * @param {DataSource} dataSource - Data source the library reads through
 * @returns {void}
 */
export function DatabaseTypeOrmHydrateUtcDatetime(dataSource: DataSource): void {
	const driver: Driver | undefined = (dataSource as Partial<DataSource> | undefined)?.driver;

	if (!driver || !DATABASE_DRIVER_TYPE_CONSTANT.SQLITE_FAMILY.has(dataSource.options.type) || HYDRATING_DRIVERS.has(driver)) {
		return;
	}

	const prepareHydratedValue: Driver["prepareHydratedValue"] = driver.prepareHydratedValue.bind(driver);

	HYDRATING_DRIVERS.add(driver);

	driver.prepareHydratedValue = (value: unknown, column: TTypeOrmColumnMetadata): unknown => {
		// TypeORM's SQLite driver converts text to a Date for exactly these column types.
		const match: null | RegExpExecArray = typeof value === "string" && (column.type === "datetime" || column.type === Date) ? ZONELESS_FRACTION_PATTERN.exec(value) : null;

		return prepareHydratedValue(match ? `${String(match.groups?.date)}T${String(match.groups?.time)}Z` : value, column) as unknown;
	};
}
