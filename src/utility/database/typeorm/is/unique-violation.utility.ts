import { QueryFailedError } from "typeorm";

const MYSQL_MARIADB_DUPLICATE_ENTRY_ERRNO: number = 1062;
const MYSQL_MARIADB_DUPLICATE_ENTRY_WITH_KEY_NAME_ERRNO: number = 1586;
const MSSQL_DUPLICATE_KEY_ERROR_NUMBER_1: number = 2601;
const MSSQL_DUPLICATE_KEY_ERROR_NUMBER_2: number = 2627;
const ORACLE_UNIQUE_CONSTRAINT_CODE: string = "ORA-00001";
const ORACLE_UNIQUE_CONSTRAINT_ERROR_NUMBER: number = 1;
// The prefix Oracle gives a UNIQUE or PRIMARY KEY failure; the rest of the message, the ORA-03301 line of 23ai included, can quote the key values
const ORACLE_UNIQUE_CONSTRAINT_MESSAGE_PREFIX: string = "ORA-00001:";

// The extended codes better-sqlite3 gives a UNIQUE or PRIMARY KEY failure
const SQLITE_UNIQUE_CONSTRAINT_CODES: ReadonlySet<string> = new Set<string>(["SQLITE_CONSTRAINT_PRIMARYKEY", "SQLITE_CONSTRAINT_ROWID", "SQLITE_CONSTRAINT_UNIQUE"]);

// The message SQLite gives a UNIQUE or PRIMARY KEY failure, after the code sqlite3 puts in front of it
const SQLITE_UNIQUE_MESSAGE_PATTERN: RegExp = /^(?:SQLITE_CONSTRAINT\w*: )?UNIQUE constraint failed/iu;

/**
 * Detects whether a TypeORM QueryFailedError is caused by a UNIQUE constraint violation.
 * The driver code, errno or SQLSTATE decides whenever the error carries one, since the MySQL, MariaDB and MSSQL message of another failure can quote a client value.
 * The message decides only for an error without any of them, and for the SQLite code `SQLITE_CONSTRAINT` of sqlite3, which every constraint shares, since SQLite writes that message itself and quotes no value.
 * Oracle decides by its code `ORA-00001` or error number 1, which no NOT NULL (ORA-01400), CHECK (ORA-02290) or FOREIGN KEY (ORA-02291, ORA-02292) failure shares.
 * On SQLite only a UNIQUE or PRIMARY KEY failure is a unique violation: a NOT NULL, CHECK or FOREIGN KEY failure is not, as on PostgreSQL, so this and `DatabaseTypeOrmIsForeignKeyViolation` never both hold.
 * @param {unknown} error - Error thrown by TypeORM
 * @returns {boolean} True if it looks like a UNIQUE constraint violation
 */
export function DatabaseTypeOrmIsUniqueViolation(error: unknown): boolean {
	const isQueryFailedError: boolean = error instanceof QueryFailedError || (error != null && typeof error === "object" && (error as { name?: unknown }).name === "QueryFailedError");

	if (!isQueryFailedError) {
		return false;
	}

	const driverErrorUnknown: unknown = error != null && typeof error === "object" ? (error as { driverError?: unknown }).driverError : undefined;
	const driverError: Record<string, unknown> | undefined = driverErrorUnknown != null && typeof driverErrorUnknown === "object" ? (driverErrorUnknown as Record<string, unknown>) : undefined;

	const code: unknown = driverError?.code;
	const errno: unknown = driverError?.errno;
	const number: unknown = driverError?.number;
	const errorNumber: unknown = driverError?.errorNum;

	// PostgreSQL (SQLSTATE): unique_violation
	if (code === "23505") {
		return true;
	}

	// MySQL / MariaDB
	if (code === "ER_DUP_ENTRY" || code === "ER_DUP_ENTRY_WITH_KEY_NAME") {
		return true;
	}

	if (errno === MYSQL_MARIADB_DUPLICATE_ENTRY_ERRNO || errno === String(MYSQL_MARIADB_DUPLICATE_ENTRY_ERRNO) || errno === MYSQL_MARIADB_DUPLICATE_ENTRY_WITH_KEY_NAME_ERRNO || errno === String(MYSQL_MARIADB_DUPLICATE_ENTRY_WITH_KEY_NAME_ERRNO)) {
		return true;
	}

	// SQLite: better-sqlite3 names the kind in an extended code, while sqlite3 gives every constraint SQLITE_CONSTRAINT and names the kind in a message that quotes no value
	if (typeof code === "string" && code.startsWith("SQLITE_CONSTRAINT")) {
		return SQLITE_UNIQUE_CONSTRAINT_CODES.has(code) || (code === "SQLITE_CONSTRAINT" && typeof driverError?.message === "string" && SQLITE_UNIQUE_MESSAGE_PATTERN.test(driverError.message));
	}

	// MSSQL
	if (number === MSSQL_DUPLICATE_KEY_ERROR_NUMBER_1 || number === MSSQL_DUPLICATE_KEY_ERROR_NUMBER_2) {
		return true;
	}

	// Oracle: node-oracledb gives the ORA code and its number; only ORA-00001 is a UNIQUE or PRIMARY KEY failure
	if (code === ORACLE_UNIQUE_CONSTRAINT_CODE || errorNumber === ORACLE_UNIQUE_CONSTRAINT_ERROR_NUMBER) {
		return true;
	}

	if (code != null || errno != null || errorNumber != null || number != null) {
		return false;
	}

	const driverMessage: unknown = driverError?.message;
	let message: string = "";

	if (typeof driverMessage === "string") {
		message = driverMessage;
	} else if (error instanceof Error) {
		message = error.message;
	} else if (error != null && typeof error === "object" && "message" in error) {
		const objectMessage: unknown = (error as { message?: unknown }).message;

		if (typeof objectMessage === "string") {
			message = objectMessage;
		}
	}

	const messageLower: string = message.toLowerCase();

	if (!messageLower) {
		return false;
	}

	// Postgres
	if (messageLower.includes("duplicate key value violates unique constraint")) {
		return true;
	}

	// MySQL
	if (messageLower.includes("duplicate entry")) {
		return true;
	}

	// SQLite
	if (messageLower.includes("unique constraint failed")) {
		return true;
	}

	// Oracle
	if (message.startsWith(ORACLE_UNIQUE_CONSTRAINT_MESSAGE_PREFIX)) {
		return true;
	}

	// MSSQL
	return messageLower.includes("cannot insert duplicate key");
}
