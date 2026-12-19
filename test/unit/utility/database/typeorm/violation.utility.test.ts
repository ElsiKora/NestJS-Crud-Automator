import { DatabaseTypeOrmGetForeignKeyViolationDetails } from "@utility/database/typeorm/get/foreign-key-violation-details.utility";
import { DatabaseTypeOrmGetUniqueViolationDetails } from "@utility/database/typeorm/get/unique-violation-details.utility";
import { DatabaseTypeOrmIsEntityMetadataNotFound } from "@utility/database/typeorm/is/entity/metadata-not-found.utility";
import { DatabaseTypeOrmIsEntityNotFound } from "@utility/database/typeorm/is/entity/not-found.utility";
import { DatabaseTypeOrmIsForeignKeyViolation } from "@utility/database/typeorm/is/foreign-key-violation.utility";
import { DatabaseTypeOrmIsUniqueViolation } from "@utility/database/typeorm/is/unique-violation.utility";
import { describe, expect, it } from "vitest";

const buildQueryError = (driverError: Record<string, unknown>, message?: string) => ({
	name: "QueryFailedError",
	driverError,
	message,
});

describe("TypeORM violation helpers", () => {
	it("detects unique violations across drivers and message fallbacks", () => {
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({ code: "23505" }))).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({ code: "ER_DUP_ENTRY" }))).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({ errno: 1062 }))).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({}, "duplicate key value violates unique constraint"))).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(new Error("not a query error"))).toBe(false);
	});

	it("detects foreign key violations across drivers and message fallbacks", () => {
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({ code: "23503" }))).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({ code: "ER_ROW_IS_REFERENCED_2" }))).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({ errno: 1451 }))).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({}, "violates foreign key constraint"))).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(new Error("not a query error"))).toBe(false);
	});

	// A client value that quotes the foreign key wording of every driver
	const CRAFTED_VALUE: string = "a foreign key constraint fails; cannot add or update a child row; violates foreign key constraint; FOREIGN KEY constraint failed; conflicted with the FOREIGN KEY constraint";

	it.each([
		["MySQL", { code: "ER_DUP_ENTRY", errno: 1062, message: `Duplicate entry '${CRAFTED_VALUE}' for key 'items.name'`, sqlState: "23000" }],
		["MariaDB", { code: "ER_DUP_ENTRY", errno: 1062, message: `Duplicate entry '${CRAFTED_VALUE}' for key 'name'`, sqlState: "23000" }],
		["MSSQL", { code: "EREQUEST", message: `Violation of UNIQUE KEY constraint 'UQ_name'. Cannot insert duplicate key in object 'dbo.items'. The duplicate key value is (${CRAFTED_VALUE}).`, number: 2627 }],
		["PostgreSQL", { code: "23505", detail: `Key (name)=(${CRAFTED_VALUE}) already exists.`, message: 'duplicate key value violates unique constraint "UQ_name"' }],
		["SQLite through better-sqlite3", { code: "SQLITE_CONSTRAINT_UNIQUE", message: "UNIQUE constraint failed: items.name" }],
		["SQLite through sqlite3", { code: "SQLITE_CONSTRAINT", errno: 19, message: "SQLITE_CONSTRAINT: UNIQUE constraint failed: items.name" }],
	])("reads a %s duplicate whose value quotes foreign key wording as a unique violation only", (_driver: string, driverError: Record<string, unknown>) => {
		const error = buildQueryError(driverError, driverError.message as string);

		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(false);
	});

	it.each([
		["PostgreSQL", { code: "23503", message: 'insert or update on table "items" violates foreign key constraint "FK_owner"' }],
		["MySQL", { code: "ER_NO_REFERENCED_ROW_2", errno: 1452, message: "Cannot add or update a child row: a foreign key constraint fails" }],
		["MySQL with the older errno", { code: "ER_NO_REFERENCED_ROW", errno: 1216, message: "Cannot add or update a child row: a foreign key constraint fails" }],
		["MySQL with the older parent row errno", { code: "ER_ROW_IS_REFERENCED", errno: 1217, message: "Cannot delete or update a parent row: a foreign key constraint fails" }],
		["MSSQL", { code: "EREQUEST", message: 'The INSERT statement conflicted with the FOREIGN KEY constraint "FK_owner".', number: 547 }],
		["SQLite through better-sqlite3", { code: "SQLITE_CONSTRAINT_FOREIGNKEY", message: "FOREIGN KEY constraint failed" }],
		["SQLite through sqlite3", { code: "SQLITE_CONSTRAINT", errno: 19, message: "SQLITE_CONSTRAINT: FOREIGN KEY constraint failed" }],
		["SQLite on a RESTRICT delete", { code: "SQLITE_CONSTRAINT_TRIGGER", message: "FOREIGN KEY constraint failed" }],
		["Oracle naming a missing row", { code: "ORA-02291", errorNum: 2291, message: "ORA-02291: integrity constraint (APP.FK_owner) violated - parent key not found\nHelp: https://docs.oracle.com/error-help/db/ora-02291/", offset: 0 }],
		["Oracle naming a row still referenced", { code: "ORA-02292", errorNum: 2292, message: "ORA-02292: integrity constraint (APP.FK_owner) violated - child record found\nHelp: https://docs.oracle.com/error-help/db/ora-02292/", offset: 0 }],
		["Oracle with its error number alone", { errorNum: 2291, message: "failed" }],
		["Oracle on a German server", { code: "ORA-02291", errorNum: 2291, message: "ORA-02291: Integritäts-Constraint (APP.FK_owner) verletzt - übergeordneter Schlüssel nicht gefunden" }],
	])("reads a %s foreign key failure as a foreign key violation only", (_driver: string, driverError: Record<string, unknown>) => {
		const error = buildQueryError(driverError, driverError.message as string);

		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(false);
	});

	it.each([
		["an INSERT naming a missing row", 'The INSERT statement conflicted with the FOREIGN KEY constraint "FK_owner". The conflict occurred in database "app", table "dbo.owners", column \'id\'.'],
		["an INSERT naming a missing row of the same table", 'The INSERT statement conflicted with the FOREIGN KEY SAME TABLE constraint "FK_parent". The conflict occurred in database "app", table "dbo.nodes", column \'id\'.'],
		["a DELETE of a row still referenced", 'The DELETE statement conflicted with the REFERENCE constraint "FK_owner". The conflict occurred in database "app", table "dbo.items", column \'ownerId\'.'],
		["a DELETE of a row the same table still references", 'The DELETE statement conflicted with the SAME TABLE REFERENCE constraint "FK_parent". The conflict occurred in database "app", table "dbo.nodes", column \'parentId\'.'],
		["a German server naming a missing row", 'Die INSERT-Anweisung steht in Konflikt mit der FOREIGN KEY-Einschränkung "FK_owner". Der Konflikt trat in der app-Datenbank, Tabelle "dbo.owners", column \'id\' auf.'],
		["a French server naming a missing row", 'L\'instruction INSERT est en conflit avec la contrainte FOREIGN KEY "FK_owner". Le conflit s\'est produit dans la base de données "app", table "dbo.owners", column \'id\'.'],
		["a German server naming a row still referenced", 'Die DELETE-Anweisung steht in Konflikt mit der REFERENCE-Einschränkung "FK_owner". Der Konflikt trat in der app-Datenbank, Tabelle "dbo.items", column \'ownerId\' auf.'],
		["a Russian server naming a missing row", 'Конфликт инструкции INSERT с ограничением FOREIGN KEY "FK_owner".'],
		["a message that names neither constraint kind", 'Конфликт инструкции INSERT с ограничением "FK_owner".'],
	])("reads MSSQL error 547 for %s as a foreign key violation", (_case: string, message: string) => {
		const error = buildQueryError({ code: "EREQUEST", message, number: 547 }, message);

		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(false);
	});

	it.each([
		["a CHECK constraint", 'The INSERT statement conflicted with the CHECK constraint "CK_items_quantity". The conflict occurred in database "app", table "dbo.items", column \'quantity\'.'],
		["a CHECK constraint whose name quotes foreign key wording", 'The UPDATE statement conflicted with the CHECK constraint "conflicted with the FOREIGN KEY constraint". The conflict occurred in database "app", table "dbo.items".'],
		["a CHECK constraint on a German server", 'Die INSERT-Anweisung steht in Konflikt mit der CHECK-Einschränkung "CK_items_quantity". Der Konflikt trat in der app-Datenbank, Tabelle "dbo.items", column \'quantity\' auf.'],
		["a CHECK constraint on a French server", 'L\'instruction UPDATE est en conflit avec la contrainte CHECK "CK_items_quantity". Le conflit s\'est produit dans la base de données "app", table "dbo.items", column \'quantity\'.'],
	])("reads MSSQL error 547 for %s as neither a foreign key nor a unique violation", (_case: string, message: string) => {
		const error = buildQueryError({ code: "EREQUEST", message, number: 547 }, message);

		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(false);
		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(false);
	});

	it.each([
		["a foreign key", 'The INSERT statement conflicted with the FOREIGN KEY constraint "FK_owner". The conflict occurred in database "app", table "dbo.owners", column \'id\'.', true],
		["a CHECK constraint", 'The INSERT statement conflicted with the CHECK constraint "CK_items_quantity". The conflict occurred in database "app", table "dbo.items", column \'quantity\'.', false],
	])("reads MSSQL error 547 for %s from the error message when the driver error carries none", (_case: string, message: string, isForeignKey: boolean) => {
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({ code: "EREQUEST", number: 547 }, message))).toBe(isForeignKey);
	});

	it.each([
		["a UNIQUE failure through better-sqlite3", { code: "SQLITE_CONSTRAINT_UNIQUE", message: "UNIQUE constraint failed: items.name" }],
		["a PRIMARY KEY failure through better-sqlite3", { code: "SQLITE_CONSTRAINT_PRIMARYKEY", message: "UNIQUE constraint failed: items.id" }],
		["a rowid failure through better-sqlite3", { code: "SQLITE_CONSTRAINT_ROWID", message: "UNIQUE constraint failed: items.rowid" }],
		["a UNIQUE failure through sqlite3", { code: "SQLITE_CONSTRAINT", errno: 19, message: "SQLITE_CONSTRAINT: UNIQUE constraint failed: items.name" }],
	])("reads SQLite %s as a unique violation only", (_case: string, driverError: Record<string, unknown>) => {
		const error = buildQueryError(driverError, driverError.message as string);

		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(false);
	});

	it.each([
		["a NOT NULL failure through better-sqlite3", { code: "SQLITE_CONSTRAINT_NOTNULL", message: "NOT NULL constraint failed: items.code" }],
		["a CHECK failure through better-sqlite3", { code: "SQLITE_CONSTRAINT_CHECK", message: "CHECK constraint failed: CHK_quantity" }],
		["a trigger that raises through better-sqlite3", { code: "SQLITE_CONSTRAINT_TRIGGER", message: "items are frozen" }],
		["a NOT NULL failure through sqlite3", { code: "SQLITE_CONSTRAINT", errno: 19, message: "SQLITE_CONSTRAINT: NOT NULL constraint failed: items.code" }],
		["a CHECK failure through sqlite3", { code: "SQLITE_CONSTRAINT", errno: 19, message: "SQLITE_CONSTRAINT: CHECK constraint failed: CHK_quantity" }],
		["a CHECK whose name quotes UNIQUE wording through sqlite3", { code: "SQLITE_CONSTRAINT", errno: 19, message: "SQLITE_CONSTRAINT: CHECK constraint failed: UNIQUE constraint failed" }],
	])("reads SQLite %s as neither a unique nor a foreign key violation, as PostgreSQL reads it", (_case: string, driverError: Record<string, unknown>) => {
		const error = buildQueryError(driverError, driverError.message as string);

		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(false);
		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(false);
	});

	it.each([
		["NOT NULL", { code: "23502", column: "code", message: 'null value in column "code" of relation "items" violates not-null constraint', table: "items" }],
		["CHECK", { code: "23514", constraint: "CHK_quantity", message: 'new row for relation "items" violates check constraint "CHK_quantity"', table: "items" }],
	])("reads a PostgreSQL %s failure as neither a unique nor a foreign key violation", (_case: string, driverError: Record<string, unknown>) => {
		const error = buildQueryError(driverError, driverError.message as string);

		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(false);
		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(false);
	});

	it.each([
		["CHECK", { code: "ORA-02290", errorNum: 2290, message: "ORA-02290: check constraint (APP.CHK_quantity) violated\nHelp: https://docs.oracle.com/error-help/db/ora-02290/", offset: 0 }],
		["NOT NULL", { code: "ORA-01400", errorNum: 1400, message: 'ORA-01400: cannot insert NULL into ("APP"."items"."quantity")\nHelp: https://docs.oracle.com/error-help/db/ora-01400/', offset: 0 }],
		["CHECK whose name quotes the foreign key code", { code: "ORA-02290", errorNum: 2290, message: "ORA-02290: check constraint (APP.ORA-02291: integrity constraint) violated" }],
	])("reads an Oracle %s failure as no foreign key violation", (_case: string, driverError: Record<string, unknown>) => {
		const error = buildQueryError(driverError, driverError.message as string);

		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(false);
	});

	it("reads an Oracle foreign key failure from the message prefix only when the error carries no code", () => {
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({}, "ORA-02291: integrity constraint (APP.FK_owner) violated - parent key not found"))).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({}, "ORA-02292: integrity constraint (APP.FK_owner) violated - child record found"))).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({}, "ORA-02290: check constraint (APP.ORA-02291) violated"))).toBe(false);
	});

	const ORACLE_UNIQUE_MESSAGE: string = "ORA-00001: unique constraint (APP.UQ_code) violated on table APP.codes columns (code)\nORA-03301: (ORA-00001 details) row with column values (code:'alpha') already exists\nHelp: https://docs.oracle.com/error-help/db/ora-00001/";

	it.each([
		["with its code", { code: "ORA-00001", errorNum: 1, message: ORACLE_UNIQUE_MESSAGE, offset: 0 }],
		["with its error number alone", { errorNum: 1, message: "failed" }],
		["on a release before 23ai", { code: "ORA-00001", errorNum: 1, message: "ORA-00001: unique constraint (APP.UQ_code) violated" }],
		["on a German server", { code: "ORA-00001", errorNum: 1, message: "ORA-00001: Unique Constraint (APP.UQ_code) verletzt" }],
	])("reads an Oracle unique violation %s as a unique violation and no foreign key violation", (_case: string, driverError: Record<string, unknown>) => {
		const error = buildQueryError(driverError, driverError.message as string);

		expect(DatabaseTypeOrmIsUniqueViolation(error)).toBe(true);
		expect(DatabaseTypeOrmIsForeignKeyViolation(error)).toBe(false);
	});

	it.each([
		["CHECK", { code: "ORA-02290", errorNum: 2290, message: "ORA-02290: check constraint (APP.CHK_quantity) violated" }],
		["NOT NULL", { code: "ORA-01400", errorNum: 1400, message: 'ORA-01400: cannot insert NULL into ("APP"."items"."quantity")' }],
		["foreign key", { code: "ORA-02291", errorNum: 2291, message: "ORA-02291: integrity constraint (APP.FK_owner) violated - parent key not found" }],
		["CHECK whose name quotes the unique code", { code: "ORA-02290", errorNum: 2290, message: "ORA-02290: check constraint (APP.ORA-00001: unique constraint) violated" }],
	])("reads an Oracle %s failure as no unique violation", (_case: string, driverError: Record<string, unknown>) => {
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError(driverError, driverError.message as string))).toBe(false);
	});

	it("reads an Oracle unique violation from the message prefix only when the error carries no code", () => {
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({}, "ORA-00001: unique constraint (APP.UQ_code) violated"))).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({}, "ORA-02290: check constraint (APP.ORA-00001) violated"))).toBe(false);
	});

	it("reads only the constraint of an Oracle unique violation, never the values its message quotes", () => {
		const details = DatabaseTypeOrmGetUniqueViolationDetails(buildQueryError({ code: "ORA-00001", errorNum: 1, message: ORACLE_UNIQUE_MESSAGE }, ORACLE_UNIQUE_MESSAGE));

		expect(details).toEqual({ constraint: "UQ_code", detail: undefined, field: undefined, table: undefined, value: undefined });
	});

	it("reads the message only when the error carries no driver code", () => {
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({ code: "ER_BAD_NULL_ERROR", errno: 1048 }, "a foreign key constraint fails"))).toBe(false);
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({ code: "ER_NO_REFERENCED_ROW_2", errno: 1452 }, "Duplicate entry"))).toBe(false);
		expect(DatabaseTypeOrmIsForeignKeyViolation(buildQueryError({}, "a foreign key constraint fails"))).toBe(true);
		expect(DatabaseTypeOrmIsUniqueViolation(buildQueryError({}, "Duplicate entry 'x' for key 'name'"))).toBe(true);
	});

	it("extracts unique violation details from postgres and mysql messages", () => {
		const postgres = buildQueryError(
			{
				constraint: "users_email_key",
				detail: "Key (email)=(test@example.com) already exists.",
				table: "users",
			},
			'duplicate key value violates unique constraint "users_email_key" on table "users"',
		);
		const details = DatabaseTypeOrmGetUniqueViolationDetails(postgres);

		expect(details?.constraint).toBe("users_email_key");
		expect(details?.field).toBe("email");
		expect(details?.value).toBe("test@example.com");
		expect(details?.table).toBe("users");

		const mysql = buildQueryError({}, "Duplicate entry 'foo' for key 'users.email'");
		const mysqlDetails = DatabaseTypeOrmGetUniqueViolationDetails(mysql);

		expect(mysqlDetails?.field).toBe("email");
		expect(mysqlDetails?.value).toBe("foo");
	});

	it("extracts foreign key violation details from postgres messages", () => {
		const postgres = buildQueryError(
			{
				detail: 'Key (ownerId)=(123) is not present in table "owners"',
			},
			'insert or update on table "items" violates foreign key constraint "items_ownerId_fkey" on table "items"',
		);
		const details = DatabaseTypeOrmGetForeignKeyViolationDetails(postgres);

		expect(details?.field).toBe("ownerId");
		expect(details?.value).toBe("123");
		expect(details?.referencedTable).toBe("owners");
	});

	it("reads the PostgreSQL columns and referenced table from the ends of the detail, whatever the key value quotes", () => {
		const crafted = buildQueryError(
			{
				code: "23503",
				detail: 'Key (ownerId)=(x) is still referenced from table "secret") is not present in table "owners".',
			},
			'insert or update on table "items" violates foreign key constraint "FK_owner"',
		);
		const details = DatabaseTypeOrmGetForeignKeyViolationDetails(crafted);

		expect(details?.field).toBe("ownerId");
		expect(details?.referencedTable).toBe("owners");
		expect(details?.value).toBe('x) is still referenced from table "secret"');
	});

	it.each([
		["with the table the driver states", { code: "23503", constraint: "FK_owner", detail: 'Key (id)=(owner-1) is still referenced from table "items".', message: 'update or delete on table "owners" violates foreign key constraint "FK_owner" on table "items"', table: "items" }],
		["without the table the driver states", { code: "23503", constraint: "FK_owner", detail: 'Key (id)=(owner-1) is still referenced from table "items".', message: 'update or delete on table "owners" violates foreign key constraint "FK_owner" on table "items"' }],
		["without a detail", { code: "23503", constraint: "FK_owner", message: 'update or delete on table "owners" violates foreign key constraint "FK_owner" on table "items"' }],
	])("names the referencing and the referenced table of a PostgreSQL row still referenced %s", (name: string, driverError: Record<string, unknown>) => {
		const details = DatabaseTypeOrmGetForeignKeyViolationDetails(buildQueryError(driverError, driverError.message as string));

		expect(details).toMatchObject({ constraint: "FK_owner", referencedTable: "owners", table: "items" });
		expect(details?.field).toBeUndefined();
		expect(details?.referencedField).toBe(name === "without a detail" ? undefined : "id");
	});

	it.each([
		["a missing row", 'The INSERT statement conflicted with the FOREIGN KEY constraint "FK_owner". The conflict occurred in database "app", table "dbo.owners", column \'id\'.', { constraint: "FK_owner", referencedField: "id", referencedTable: "dbo.owners" }],
		["a missing row of the same table", 'The UPDATE statement conflicted with the FOREIGN KEY SAME TABLE constraint "FK_parent". The conflict occurred in database "app", table "dbo.nodes", column \'id\'.', { constraint: "FK_parent", referencedField: "id", referencedTable: "dbo.nodes" }],
		["a row still referenced", 'The DELETE statement conflicted with the REFERENCE constraint "FK_owner". The conflict occurred in database "app", table "dbo.items", column \'ownerId\'.', { constraint: "FK_owner", field: "ownerId", table: "dbo.items" }],
	])("reads the constraint and the side the MSSQL message names for %s", (_case: string, message: string, expected: Record<string, string>) => {
		const details = DatabaseTypeOrmGetForeignKeyViolationDetails(buildQueryError({ code: "EREQUEST", message, number: 547 }, message));

		expect(Object.fromEntries(Object.entries(details ?? {}).filter(([, value]: [string, unknown]): boolean => value !== undefined))).toEqual(expected);
	});

	it.each([
		["a missing row", "ORA-02291: integrity constraint (APP.FK_owner) violated - parent key not found\nHelp: https://docs.oracle.com/error-help/db/ora-02291/", { code: "ORA-02291", errorNum: 2291 }],
		["a row still referenced", "ORA-02292: integrity constraint (APP.FK_owner) violated - child record found\nHelp: https://docs.oracle.com/error-help/db/ora-02292/", { code: "ORA-02292", errorNum: 2292 }],
		["a missing row on a German server", "ORA-02291: Integritäts-Constraint (APP.FK_owner) verletzt - übergeordneter Schlüssel nicht gefunden", { code: "ORA-02291", errorNum: 2291 }],
	])("reads the constraint, after its owner, of an Oracle message for %s, and no table", (_case: string, message: string, driverError: Record<string, unknown>) => {
		const details = DatabaseTypeOrmGetForeignKeyViolationDetails(buildQueryError({ ...driverError, message }, message));

		expect(Object.fromEntries(Object.entries(details ?? {}).filter(([, value]: [string, unknown]): boolean => value !== undefined))).toEqual({ constraint: "FK_owner" });
	});

	it("reads no constraint from an Oracle CHECK message", () => {
		const message: string = "ORA-02290: check constraint (APP.CHK_quantity) violated";

		expect(DatabaseTypeOrmGetForeignKeyViolationDetails(buildQueryError({ code: "ORA-02290", errorNum: 2290, message }, message))?.constraint).toBeUndefined();
	});

	it("reads the table that holds a MySQL foreign key in front of the constraint", () => {
		const message: string = "Cannot add or update a child row: a foreign key constraint fails (`app`.`items`, CONSTRAINT `FK_owner` FOREIGN KEY (`ownerId`) REFERENCES `owners` (`id`))";
		const details = DatabaseTypeOrmGetForeignKeyViolationDetails(buildQueryError({ code: "ER_NO_REFERENCED_ROW_2", errno: 1452, message }, message));

		expect(details).toMatchObject({ constraint: "FK_owner", field: "ownerId", referencedField: "id", referencedTable: "owners", table: "items" });
	});

	it("detects entity not found errors", () => {
		expect(DatabaseTypeOrmIsEntityNotFound({ name: "EntityNotFoundError" })).toBe(true);
		expect(DatabaseTypeOrmIsEntityNotFound({ message: "Could not find any entity of type" })).toBe(true);
		expect(DatabaseTypeOrmIsEntityNotFound(new Error("other error"))).toBe(false);
	});

	it("detects metadata not found errors", () => {
		expect(DatabaseTypeOrmIsEntityMetadataNotFound({ name: "EntityMetadataNotFoundError" })).toBe(true);
		expect(DatabaseTypeOrmIsEntityMetadataNotFound({ message: "No metadata for Foo" })).toBe(true);
		expect(DatabaseTypeOrmIsEntityMetadataNotFound(new Error("other error"))).toBe(false);
	});
});
