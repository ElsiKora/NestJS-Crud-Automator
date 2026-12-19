import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { Driver } from "typeorm";

import { API_CONTROLLER_CURSOR_MILLISECOND_TIMESTAMP_MAXIMUM_PRECISION } from "@constant/api-controller-cursor.constant";
import { DATABASE_COLUMN_TYPE_CONSTANT } from "@constant/database-column-type.constant";
import { DATABASE_DRIVER_TYPE_CONSTANT } from "@constant/database-driver-type.constant";

/**
 * Tells from metadata whether a key column may hold date-time values below the millisecond, which a JavaScript `Date` cannot tell apart.
 * A date-time or instant column counts when it declares a precision above 3, or none, except a `datetime` without precision, which MySQL and MariaDB keep at whole seconds.
 * On the SQLite family every date-time column counts, because SQLite keeps the text a writer gives, with any number of fractional digits.
 * @param {Driver} driver - Driver of the data source
 * @param {TTypeOrmColumnMetadata} column - Key column
 * @returns {boolean} Whether two values of the column may hydrate to one `Date`
 */
export function DatabaseTypeOrmIsSubMillisecondKey(driver: Driver, column: TTypeOrmColumnMetadata): boolean {
	const columnType: string = driver.normalizeType(column);

	if (!DATABASE_COLUMN_TYPE_CONSTANT.DATE_TIME.has(columnType) && !DATABASE_COLUMN_TYPE_CONSTANT.INSTANT.has(columnType)) {
		return false;
	}

	if (DATABASE_DRIVER_TYPE_CONSTANT.SQLITE_FAMILY.has(driver.options.type)) {
		return true;
	}

	if (typeof column.precision === "number") {
		return column.precision > API_CONTROLLER_CURSOR_MILLISECOND_TIMESTAMP_MAXIMUM_PRECISION;
	}

	return columnType !== "datetime";
}
