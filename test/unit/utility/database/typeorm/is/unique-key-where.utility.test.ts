import type { EntityMetadata } from "typeorm";

import { DatabaseTypeOrmIsUniqueKeyWhere } from "@utility/database/typeorm/is/unique-key-where.utility";
import { And, Equal, In, IsNull, LessThan, MoreThanOrEqual, Not, Or } from "typeorm";
import { describe, expect, it } from "vitest";

const DAY: Date = new Date("2026-01-02T00:00:00.000Z");
const column = (propertyPath: string, isEmbedded: boolean = false, type: unknown = "varchar"): unknown => ({ embeddedMetadata: isEmbedded ? {} : undefined, propertyPath, type });

const metadata: EntityMetadata = {
	dataSource: { options: { type: "postgres" } },
	indices: [
		{ columns: [column("slug")], isUnique: true, synchronize: true },
		{ columns: [column("slot")], isUnique: true, synchronize: true, where: "slot IS NOT NULL" },
		{ columns: [column("name")], isUnique: false, synchronize: true },
	],
	primaryColumns: [column("id"), column("createdAt", false, "timestamptz")],
	uniques: [{ columns: [column("region"), column("code")] }, { columns: [column("position")], deferrable: "INITIALLY DEFERRED" }, { columns: [column("address.zip", true)] }, { columns: [column("number", false, "int")] }, { columns: [column("label", false, String)] }],
} as unknown as EntityMetadata;

describe("DatabaseTypeOrmIsUniqueKeyWhere", () => {
	it.each<[string, unknown]>([
		["the whole primary key", { createdAt: DAY, id: "a" }],
		["the whole primary key as operators, next to other conditions", { createdAt: Equal(DAY), id: And(In(["a", "b"]), Equal("a")), name: "x" }],
		["a composite unique constraint", { code: "c", region: "eu" }],
		["a unique index", { slug: "s" }],
		["a number for a numeric column", { number: 7 }],
		[
			"the same key in every branch",
			[
				{ createdAt: DAY, id: "a", name: "x" },
				{ createdAt: Equal(new Date(DAY)), id: Equal("a") },
			],
		],
	])("accepts %s", (_label: string, where: unknown) => {
		expect(DatabaseTypeOrmIsUniqueKeyWhere(metadata, where)).toBe(true);
	});

	it.each<[string, unknown]>([
		["a part of a key", { id: "a" }],
		["a range over a key column", { createdAt: And(MoreThanOrEqual(DAY), LessThan(DAY)), id: "a" }],
		["a partial unique index", { slot: "s" }],
		["a deferrable unique constraint", { position: 1 }],
		["a plain index", { name: "x" }],
		["a key of an embedded object", { "address.zip": "1" }],
		["different keys in two branches", [{ slug: "a" }, { slug: "b" }]],
		["different unique keys in two branches", [{ slug: "a" }, { code: "c", region: "eu" }]],
		["a branch without the key", [{ slug: "a" }, { name: "x" }]],
		["a negated value", { slug: Not("a") }],
		["a null check", { slug: IsNull() }],
		["a value list", { slug: In(["a"]) }],
		["alternatives", { slug: Or(Equal("a"), Equal("b")) }],
		["a null value", { slug: null }],
		["an undefined value", { slug: undefined }],
		["a number for a varchar column", { slug: 0 }],
		["a number for a column declared as String", { label: 0 }],
		["no where", undefined],
		["an empty list of branches", []],
	])("refuses %s", (_label: string, where: unknown) => {
		expect(DatabaseTypeOrmIsUniqueKeyWhere(metadata, where)).toBe(false);
	});
});
