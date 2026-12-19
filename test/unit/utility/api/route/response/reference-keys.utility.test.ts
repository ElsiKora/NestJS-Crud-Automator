import "reflect-metadata";

import { ApiRouteResponseReferenceKeys, ApiRouteResponseRelationReferenceKeys } from "@utility/api/route/response/reference-keys.utility";
import { ChildEntity, Column, Entity, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn, type Relation, TableInheritance } from "typeorm";
import { describe, expect, it } from "vitest";

@Entity("reference_keys_unit_ledgers")
class ReferenceKeysUnitLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@PrimaryColumn({ type: "varchar" })
	public createdAt!: string;
}

@Entity("reference_keys_unit_codes")
class ReferenceKeysUnitCodeEntity {
	@PrimaryColumn({ type: "varchar" })
	public code!: string;

	@Column({ type: "varchar" })
	public id!: string;
}

@Entity("reference_keys_unit_accounts")
class ReferenceKeysUnitAccountEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;
}

@Entity("reference_keys_unit_entries")
class ReferenceKeysUnitEntryEntity {
	@ManyToOne(() => ReferenceKeysUnitAccountEntity)
	public account!: Relation<ReferenceKeysUnitAccountEntity>;

	@ManyToOne(() => ReferenceKeysUnitCodeEntity)
	public code!: Relation<ReferenceKeysUnitCodeEntity>;

	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ManyToOne(() => ReferenceKeysUnitLedgerEntity)
	public ledger!: Relation<ReferenceKeysUnitLedgerEntity>;
}

@Entity("reference_keys_unit_sti_roots")
@TableInheritance({ column: { name: "kind", type: "varchar" } })
class ReferenceKeysUnitStiRootEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@Column({ type: "varchar" })
	public kind!: string;

	@ManyToOne(() => ReferenceKeysUnitAccountEntity)
	public account!: Relation<ReferenceKeysUnitAccountEntity>;
}

@ChildEntity("card")
class ReferenceKeysUnitStiCardEntity extends ReferenceKeysUnitStiRootEntity {
	@ManyToOne(() => ReferenceKeysUnitLedgerEntity)
	public ledger!: Relation<ReferenceKeysUnitLedgerEntity>;
}

@ChildEntity("note")
class ReferenceKeysUnitStiNoteEntity extends ReferenceKeysUnitStiRootEntity {
	@ManyToOne(() => ReferenceKeysUnitCodeEntity)
	public ledger!: Relation<ReferenceKeysUnitCodeEntity>;
}

describe("ApiRouteResponseReferenceKeys", () => {
	it.each([
		[["id"], undefined, ["id"]],
		[["id"], "id", ["id"]],
		[[], undefined, ["id"]],
		[["id", "createdAt"], undefined, ["id", "createdAt"]],
		[["id", "createdAt"], "id", ["id", "createdAt"]],
		[["code"], undefined, ["code"]],
		[["id", "createdAt"], "code", ["code"]],
	])("publishes for primary key %j and key %s: %j", (primaryKeys: Array<string>, key: string | undefined, expected: Array<string>) => {
		expect(ApiRouteResponseReferenceKeys(primaryKeys, key)).toEqual(expected);
	});
});

describe("ApiRouteResponseRelationReferenceKeys", () => {
	it("reads the primary key of each relation target", () => {
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitEntryEntity, "account")).toEqual(["id"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitEntryEntity, "ledger")).toEqual(["id", "createdAt"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitEntryEntity, "code", "id")).toEqual(["code"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitEntryEntity, "ledger", "createdAt")).toEqual(["createdAt"]);
	});

	it("publishes the configured key, id by default, for a relation or entity the metadata does not name", () => {
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitEntryEntity, "missing")).toEqual(["id"]);
		expect(ApiRouteResponseRelationReferenceKeys(undefined, "ledger", "code")).toEqual(["code"]);
		expect(ApiRouteResponseRelationReferenceKeys(class NotAnEntity {}, "ledger")).toEqual(["id"]);
	});

	it("reads a relation declared only on a child entity from the child entity a row belongs to", () => {
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitStiRootEntity, "ledger", undefined, Object.assign(new ReferenceKeysUnitStiCardEntity(), { kind: "card" }))).toEqual(["id", "createdAt"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitStiRootEntity, "ledger", undefined, new ReferenceKeysUnitStiNoteEntity())).toEqual(["code"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitStiRootEntity, "ledger", undefined, { kind: "card" })).toEqual(["id", "createdAt"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitStiRootEntity, "ledger", "id", { kind: "note" })).toEqual(["code"]);
	});

	it("reads a relation of the root from the root, and a child-only relation of a row without a known discriminator from the first child entity that declares it", () => {
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitStiRootEntity, "account", undefined, { kind: "card" })).toEqual(["id"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitStiRootEntity, "ledger", undefined, { kind: "unknown" })).toEqual(["id", "createdAt"]);
		expect(ApiRouteResponseRelationReferenceKeys(ReferenceKeysUnitStiRootEntity, "ledger")).toEqual(["id", "createdAt"]);
	});
});
