import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { EntityMetadata } from "typeorm";

import { DatabaseTypeOrmGetForeignKeyViolationDetails } from "@utility/database/typeorm/get/foreign-key-violation-details.utility";

/**
 * Resolves the column of an entity whose value a foreign key violation refused, through the constraint the driver names.
 * It answers only when the driver names the constraint and that name is exactly one foreign key of the entity over a single column. A table the driver names must be the entity's table, and a referenced table the one the foreign key references, so a constraint of the same name on another table never resolves.
 * Oracle names only the constraint, and constraint names are unique within its schema, so the name alone decides there.
 * SQLite names no constraint, so it never resolves there, and neither does a foreign key over several columns.
 * @param {unknown} error - Foreign key violation thrown by TypeORM.
 * @param {EntityMetadata} metadata - Metadata of the entity the write targeted.
 * @returns {TTypeOrmColumnMetadata | undefined} The column of the violated foreign key, or undefined when the driver does not name it unambiguously.
 */
export function DatabaseTypeOrmGetViolatedForeignKeyColumn(error: unknown, metadata: EntityMetadata): TTypeOrmColumnMetadata | undefined {
	const violation: ReturnType<typeof DatabaseTypeOrmGetForeignKeyViolationDetails> = DatabaseTypeOrmGetForeignKeyViolationDetails(error);

	if (violation?.constraint === undefined || (violation.table !== undefined && !isSameTable(violation.table, metadata.tableName))) {
		return undefined;
	}

	const foreignKeys: Array<EntityMetadata["foreignKeys"][number]> = metadata.foreignKeys.filter((foreignKey: EntityMetadata["foreignKeys"][number]): boolean => foreignKey.name === violation.constraint);
	const foreignKey: EntityMetadata["foreignKeys"][number] | undefined = foreignKeys.length === 1 ? foreignKeys[0] : undefined;

	if (foreignKey?.columns.length !== 1 || (violation.referencedTable !== undefined && !isSameTable(violation.referencedTable, foreignKey.referencedEntityMetadata.tableName))) {
		return undefined;
	}

	return foreignKey.columns[0];
}

/**
 * Tells whether a table the driver names is the table of an entity. MSSQL names it with its schema, such as `dbo.items`, so only the last part is compared.
 * @param {string} named - Table the driver names.
 * @param {string} tableName - Table name of the entity.
 * @returns {boolean} Whether both name the same table.
 */
function isSameTable(named: string, tableName: string): boolean {
	return named === tableName || named.endsWith(`.${tableName}`);
}
