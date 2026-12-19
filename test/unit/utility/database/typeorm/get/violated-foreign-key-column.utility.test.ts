import "reflect-metadata";

import type { EntityMetadata, Relation } from "typeorm";

import { DatabaseTypeOrmGetViolatedForeignKeyColumn } from "@utility/database/typeorm/get/violated-foreign-key-column.utility";
import { Column, DataSource, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

@Entity("vfk_owners")
class VfkOwnerEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;
}

@Entity("vfk_sites")
class VfkSiteEntity {
	@PrimaryColumn({ type: "varchar" })
	public regionCode!: string;

	@PrimaryColumn({ type: "varchar" })
	public siteCode!: string;
}

@Entity("vfk_items")
class VfkItemEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ManyToOne(() => VfkOwnerEntity)
	@JoinColumn({ foreignKeyConstraintName: "FK_item_owner", name: "ownerId" })
	public owner?: Relation<VfkOwnerEntity>;

	@Column({ type: "varchar" })
	public ownerId!: string;

	// No own column: TypeORM names the join column after the relation
	@ManyToOne(() => VfkOwnerEntity)
	@JoinColumn({ foreignKeyConstraintName: "FK_item_reviewer" })
	public reviewer?: Relation<VfkOwnerEntity>;

	@JoinColumn([
		{ name: "regionCode", referencedColumnName: "regionCode" },
		{ name: "siteCode", referencedColumnName: "siteCode" },
	])
	@ManyToOne(() => VfkSiteEntity, { createForeignKeyConstraints: true })
	public site?: Relation<VfkSiteEntity>;
}

const queryError = (driverError: Record<string, unknown>): object => ({ driverError, message: driverError.message, name: "QueryFailedError" });

describe("DatabaseTypeOrmGetViolatedForeignKeyColumn", () => {
	let dataSource: DataSource;
	let metadata: EntityMetadata;
	let siteForeignKey: string;

	beforeAll(async () => {
		dataSource = await new DataSource({ database: ":memory:", entities: [VfkOwnerEntity, VfkSiteEntity, VfkItemEntity], synchronize: true, type: "better-sqlite3" }).initialize();
		metadata = dataSource.getMetadata(VfkItemEntity);
		siteForeignKey = metadata.foreignKeys.find((foreignKey: EntityMetadata["foreignKeys"][number]): boolean => foreignKey.columns.length === 2)?.name ?? "";
	});

	afterAll(async () => {
		await dataSource.destroy();
	});

	it.each([
		["PostgreSQL", { code: "23503", constraint: "FK_item_owner", detail: 'Key (ownerId)=(x) is not present in table "vfk_owners".', message: 'insert or update on table "vfk_items" violates foreign key constraint "FK_item_owner"', table: "vfk_items" }],
		["MySQL", { code: "ER_NO_REFERENCED_ROW_2", errno: 1452, message: "Cannot add or update a child row: a foreign key constraint fails (`app`.`vfk_items`, CONSTRAINT `FK_item_owner` FOREIGN KEY (`ownerId`) REFERENCES `vfk_owners` (`id`))" }],
		["MSSQL", { code: "EREQUEST", message: 'The INSERT statement conflicted with the FOREIGN KEY constraint "FK_item_owner". The conflict occurred in database "app", table "dbo.vfk_owners", column \'id\'.', number: 547 }],
		["Oracle", { code: "ORA-02291", errorNum: 2291, message: "ORA-02291: integrity constraint (APP.FK_item_owner) violated - parent key not found\nHelp: https://docs.oracle.com/error-help/db/ora-02291/" }],
	])("resolves the column of a single-column foreign key the %s error names", (_driver: string, driverError: Record<string, unknown>) => {
		expect(DatabaseTypeOrmGetViolatedForeignKeyColumn(queryError(driverError), metadata)?.propertyName).toBe("ownerId");
	});

	it("resolves the join column of a relation without its own column to the relation property", () => {
		const column = DatabaseTypeOrmGetViolatedForeignKeyColumn(queryError({ code: "23503", constraint: "FK_item_reviewer", message: 'insert or update on table "vfk_items" violates foreign key constraint "FK_item_reviewer"', table: "vfk_items" }), metadata);

		expect(column?.propertyName).toBe("reviewer");
		expect(column?.relationMetadata?.propertyName).toBe("reviewer");
	});

	it.each([
		["SQLite, which names no constraint", { code: "SQLITE_CONSTRAINT_FOREIGNKEY", message: "FOREIGN KEY constraint failed" }],
		["an Oracle constraint the entity does not declare", { code: "ORA-02291", errorNum: 2291, message: "ORA-02291: integrity constraint (APP.FK_other) violated - parent key not found" }],
		["a constraint the entity does not declare", { code: "23503", constraint: "FK_other", message: 'insert or update on table "vfk_items" violates foreign key constraint "FK_other"', table: "vfk_items" }],
		["a constraint of the same name on another table", { code: "23503", constraint: "FK_item_owner", message: 'insert or update on table "vfk_notes" violates foreign key constraint "FK_item_owner"', table: "vfk_notes" }],
		["a constraint that references another table", { code: "ER_NO_REFERENCED_ROW_2", errno: 1452, message: "Cannot add or update a child row: a foreign key constraint fails (`app`.`vfk_items`, CONSTRAINT `FK_item_owner` FOREIGN KEY (`ownerId`) REFERENCES `vfk_sites` (`id`))" }],
	])("resolves nothing for %s", (_case: string, driverError: Record<string, unknown>) => {
		expect(DatabaseTypeOrmGetViolatedForeignKeyColumn(queryError(driverError), metadata)).toBeUndefined();
	});

	it("resolves nothing for a foreign key over several columns", () => {
		expect(siteForeignKey).not.toBe("");
		expect(DatabaseTypeOrmGetViolatedForeignKeyColumn(queryError({ code: "23503", constraint: siteForeignKey, message: `insert or update on table "vfk_items" violates foreign key constraint "${siteForeignKey}"`, table: "vfk_items" }), metadata)).toBeUndefined();
	});
});
