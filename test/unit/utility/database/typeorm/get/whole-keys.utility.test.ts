import type { EntityMetadata } from "typeorm";

import { DatabaseTypeOrmGetWholeKeys } from "@utility/database/typeorm/get/whole-keys.utility";
import { describe, expect, it } from "vitest";

const index = (name: string, extra: Record<string, unknown> = {}): unknown => ({ columns: [name], isUnique: true, synchronize: true, ...extra });

const createMetadata = (type: string): EntityMetadata =>
	({
		dataSource: { options: { type } },
		indices: [index("unique"), index("plain", { isUnique: false }), index("partial", { where: "x" }), index("manual", { synchronize: false }), index("nullFiltered", { isNullFiltered: true }), index("sparse", { isSparse: true }), index("empty", { columns: [] })],
		primaryColumns: ["id", "tenant"],
		uniques: [{ columns: ["left", "right"] }, { columns: ["deferred"], deferrable: "INITIALLY DEFERRED" }, { columns: [] }],
	}) as unknown as EntityMetadata;

describe("DatabaseTypeOrmGetWholeKeys", () => {
	it("lists the primary key, the immediate unique constraints and the unique indexes over whole rows", () => {
		expect(DatabaseTypeOrmGetWholeKeys(createMetadata("postgres"))).toEqual([["id", "tenant"], ["left", "right"], ["unique"]]);
	});

	it("lists only the primary key on CockroachDB", () => {
		expect(DatabaseTypeOrmGetWholeKeys(createMetadata("cockroachdb"))).toEqual([["id", "tenant"]]);
	});

	it("lists no key for an entity without one", () => {
		expect(DatabaseTypeOrmGetWholeKeys({ ...createMetadata("cockroachdb"), primaryColumns: [] } as unknown as EntityMetadata)).toEqual([]);
	});
});
