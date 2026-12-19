import { QueryFailedError } from "typeorm";

// Oracle names the constraint after its owner in parentheses, `ORA-02291: integrity constraint (OWNER.FK_...) violated - parent key not found`, and the text around it follows the server language; it names no table and no column
const ORACLE_CONSTRAINT_PATTERN: RegExp = /^ORA-0229[12]: [^(]*\([^.()]+\.(?<constraint>[^()]+)\)/u;

/**
 * Extracts best-effort details from a TypeORM FOREIGN KEY violation (QueryFailedError).
 * PostgreSQL states the constraint and table itself and names the columns in its detail; the MySQL and MariaDB message names the constraint, both tables and both columns; the MSSQL message names the constraint and, by the constraint kind, either the referenced table and column of a missing row or the referencing table and column of a row still referenced. Oracle names only the constraint, after its owner, for `ORA-02291` and `ORA-02292`. SQLite names nothing.
 * The PostgreSQL detail is read from both ends: the key columns from its start and the table it names from its end, so a key value cannot stand in for either.
 * `table` and `field` name the referencing table and its key columns, and `referencedTable` and `referencedField` the table and columns they reference, in either direction: a PostgreSQL detail of a row still referenced names the referenced columns and the referencing table, and its message names the referenced table first.
 * `detail` and `value` quote the client key value; the other fields are schema names.
 * @param {unknown} error - Error thrown by TypeORM
 * @returns {{ constraint?: string; detail?: string; field?: string; referencedField?: string; referencedTable?: string; table?: string; value?: string } | undefined}
 * Foreign key violation details, when available.
 */
export function DatabaseTypeOrmGetForeignKeyViolationDetails(error: unknown): { constraint?: string; detail?: string; field?: string; referencedField?: string; referencedTable?: string; table?: string; value?: string } | undefined {
	const isQueryFailedError: boolean = error instanceof QueryFailedError || (error != null && typeof error === "object" && (error as { name?: unknown }).name === "QueryFailedError");

	if (!isQueryFailedError) {
		return undefined;
	}

	let driverError: Record<string, unknown> | undefined;

	if (error != null && typeof error === "object") {
		const driverErrorUnknown: unknown = (error as { driverError?: unknown }).driverError;

		if (driverErrorUnknown != null && typeof driverErrorUnknown === "object") {
			driverError = driverErrorUnknown as Record<string, unknown>;
		}
	}

	const constraintFromDriver: string | undefined = typeof driverError?.constraint === "string" ? driverError.constraint : undefined;
	const detail: string | undefined = typeof driverError?.detail === "string" ? driverError.detail : undefined;
	const tableFromDriver: string | undefined = typeof driverError?.table === "string" ? driverError.table : undefined;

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

	let field: string | undefined;
	let referencedField: string | undefined;
	let referencedTable: string | undefined;
	let value: string | undefined;

	const detailOrMessage: string = detail ?? message;

	const postgresMissingMatch: null | RegExpExecArray = /^Key \((?<field>[^)]+)\)=\((?<value>.*)\) is not present in table "(?<referencedTable>[^"]+)"\.?$/su.exec(detailOrMessage);

	if (postgresMissingMatch) {
		field = postgresMissingMatch.groups?.field;
		value = postgresMissingMatch.groups?.value;
		referencedTable = postgresMissingMatch.groups?.referencedTable;
	}

	let referencingTable: string | undefined;

	// A row still referenced: the detail names the referenced key columns and the referencing table, and the message the referenced table first
	const postgresReferencedMatch: null | RegExpExecArray = /^Key \((?<referencedField>[^)]+)\)=\((?<value>.*)\) is still referenced from table "(?<table>[^"]+)"\.?$/su.exec(detailOrMessage);

	if (postgresReferencedMatch) {
		referencedField = postgresReferencedMatch.groups?.referencedField;
		value ??= postgresReferencedMatch.groups?.value;
		referencingTable = postgresReferencedMatch.groups?.table;
	}

	const postgresParentRowMatch: null | RegExpExecArray = /^update or delete on table "(?<referencedTable>[^"]+)" violates foreign key constraint "[^"]*" on table "(?<table>[^"]+)"$/u.exec(message);

	if (postgresParentRowMatch) {
		referencedTable ??= postgresParentRowMatch.groups?.referencedTable;
		referencingTable ??= postgresParentRowMatch.groups?.table;
	}

	const mysqlForeignKeyMatch: null | RegExpExecArray = /FOREIGN KEY \(`(?<field>[^`]+)`\) REFERENCES `(?<referencedTable>[^`]+)` \(`(?<referencedField>[^`]+)`\)/.exec(detailOrMessage);

	if (mysqlForeignKeyMatch) {
		field ??= mysqlForeignKeyMatch.groups?.field;
		referencedTable ??= mysqlForeignKeyMatch.groups?.referencedTable;
		referencedField ??= mysqlForeignKeyMatch.groups?.referencedField;
	}

	// MySQL and MariaDB name the table that holds the foreign key, after its database, in front of the constraint
	const mysqlTableMatch: null | RegExpExecArray = /a foreign key constraint fails \(`[^`]+`\.`(?<table>[^`]+)`, CONSTRAINT `/u.exec(detailOrMessage);

	if (mysqlTableMatch) {
		referencingTable ??= mysqlTableMatch.groups?.table;
	}

	// MSSQL names the constraint kind first: a FOREIGN KEY conflict names the referenced table and column, a REFERENCE conflict the referencing ones
	const mssqlMatch: null | RegExpExecArray = /^The \w+ statement conflicted with the (?<kind>FOREIGN KEY(?: SAME TABLE)?|(?:SAME TABLE )?REFERENCE) constraint "(?<constraint>[^"]+)"\. The conflict occurred in database "[^"]*", table "(?<table>[^"]+)"(?:, column '(?<column>[^']+)')?\.$/iu.exec(message);
	let constraintFromMessage: string | undefined = mssqlMatch?.groups?.constraint;

	if (mssqlMatch?.groups?.kind?.toUpperCase().startsWith("FOREIGN KEY")) {
		referencedTable ??= mssqlMatch.groups.table;
		referencedField ??= mssqlMatch.groups.column;
	} else if (mssqlMatch) {
		referencingTable ??= mssqlMatch.groups?.table;
		field ??= mssqlMatch.groups?.column;
	}

	if (!constraintFromMessage) {
		const postgresConstraintMatch: null | RegExpExecArray = /foreign key constraint "(?<constraint>[^"]+)"/.exec(message);
		const mysqlConstraintMatch: null | RegExpExecArray = /CONSTRAINT `(?<constraint>[^`]+)`/.exec(detailOrMessage);

		const oracleConstraintMatch: null | RegExpExecArray = ORACLE_CONSTRAINT_PATTERN.exec(message);

		constraintFromMessage = postgresConstraintMatch?.groups?.constraint ?? mysqlConstraintMatch?.groups?.constraint ?? oracleConstraintMatch?.groups?.constraint;
	}

	const constraint: string | undefined = constraintFromDriver ?? constraintFromMessage;

	let table: string | undefined = tableFromDriver ?? referencingTable;

	if (!table) {
		const postgresTableMatch: null | RegExpExecArray = /^insert or update on table "(?<table>[^"]+)"/.exec(message);

		if (postgresTableMatch) {
			table = postgresTableMatch.groups?.table;
		}
	}

	return {
		constraint,
		detail,
		field,
		referencedField,
		referencedTable,
		table,
		value,
	};
}
