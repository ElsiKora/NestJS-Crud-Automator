const MINIMUM_RANGE_PRECISION: number = 4;
const MAXIMUM_RANGE_PRECISION: number = 6;
// PostgreSQL and CockroachDB keep microseconds in a timestamptz that declares no precision.
const RANGE_INSTANT_COLUMN_TYPES: ReadonlySet<string> = new Set<string>(["timestamptz", "timestamp with time zone"]);

/**
 * Tells whether a path value of a date and time key column names the millisecond `[t, t + 1 ms)` instead of one exact instant, because the column keeps finer values than a JavaScript `Date` does.
 * A timestamptz column qualifies with precision 4 to 6 or with no precision, which PostgreSQL stores as 6. A `datetime` column, as MySQL, MariaDB and SQLite declare it, qualifies with precision 4 to 6.
 * A `timestamp` column never qualifies: PostgreSQL and CockroachDB keep it as a wall-clock time, and MySQL and MariaDB convert it through the session time zone. Neither do the wall-clock `timestamp without time zone`, `datetime2` and `smalldatetime`, nor a `datetimeoffset`, which SQL Server compares with the `DateTime` a `Date` binds as.
 * @param {string | undefined} columnType - Column type, as declared or as `driver.normalizeType` returns it.
 * @param {null | number | undefined} precision - Declared fractional second precision.
 * @returns {boolean} Whether the path value matches the millisecond it names.
 */
export function ApiControllerPathIsMillisecondRange(columnType: string | undefined, precision: null | number | undefined): boolean {
	const isFinerPrecision: boolean = typeof precision === "number" && precision >= MINIMUM_RANGE_PRECISION && precision <= MAXIMUM_RANGE_PRECISION;

	if (columnType !== undefined && RANGE_INSTANT_COLUMN_TYPES.has(columnType)) {
		return precision === undefined || precision === null || isFinerPrecision;
	}

	return columnType === "datetime" && isFinerPrecision;
}
