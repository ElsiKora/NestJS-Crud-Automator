// A cursor token value of an order field that a JS Date carries exactly: millisecond UTC text.
export const API_CONTROLLER_CURSOR_TIMESTAMP_PATTERN: RegExp = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
// A cursor token value of a microsecond timestamptz order field: the database's own UTC text with six fractional digits.
export const API_CONTROLLER_CURSOR_EXACT_TIMESTAMP_PATTERN: RegExp = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;
// The PostgreSQL to_char format that writes a UTC timestamp as the exact cursor token value.
export const API_CONTROLLER_CURSOR_EXACT_TIMESTAMP_FORMAT: string = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
// The largest timestamptz precision whose values a JS Date carries exactly.
export const API_CONTROLLER_CURSOR_MILLISECOND_TIMESTAMP_MAXIMUM_PRECISION: number = 3;
// The largest timestamptz precision PostgreSQL stores, and the precision of a column that declares none.
export const API_CONTROLLER_CURSOR_TIMESTAMP_MAXIMUM_PRECISION: number = 6;
export const API_CONTROLLER_CURSOR_TOKEN_MAX_LENGTH: number = 8192;
