import type { FindOperator } from "typeorm";

import { BadRequestException } from "@nestjs/common";
import { ApiControllerPathIsExactInstant } from "@utility/api/controller/path/is-exact-instant.utility";
import { ApiControllerPathIsMillisecondRange } from "@utility/api/controller/path/is-millisecond-range.utility";
import { ApiControllerPathWhere } from "@utility/api/controller/path/where.utility";
import { DataSource, Entity, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const INSTANT: string = "2026-03-29T01:02:03.456Z";
const MAPPINGS: ReadonlyArray<{ field: string; parameter: string }> = [
	{ field: "id", parameter: "id" },
	{ field: "createdAt", parameter: "createdAt" },
];

@Entity("millisecond_range_rows")
class MillisecondRangeRowEntity {
	@PrimaryColumn({ precision: 6, type: "datetime" })
	public createdAt!: Date;

	@PrimaryColumn({ type: "varchar" })
	public id!: string;
}

/**
 * Builds the where clause of a composite path whose createdAt column keeps finer values than a millisecond.
 * @param {unknown} value - Path value of createdAt.
 * @returns {Record<string, unknown>} The where clause.
 */
function buildRangeWhere(value: unknown): Record<string, unknown> {
	return ApiControllerPathWhere({ createdAt: value, id: "a" } as never, MAPPINGS, new Set<string>(["createdAt"]), { createdAt: value, id: "a" }, new Set<string>(["createdAt"])) as Record<string, unknown>;
}

describe("ApiControllerPathIsMillisecondRange", () => {
	it.each([
		["timestamptz", undefined],
		["timestamptz", null],
		["timestamptz", 4],
		["timestamptz", 6],
		["timestamp with time zone", undefined],
		["timestamp with time zone", 5],
		["datetime", 4],
		["datetime", 6],
	])("matches the millisecond of a %s column with precision %s", (columnType: string, precision: null | number | undefined) => {
		expect(ApiControllerPathIsMillisecondRange(columnType, precision)).toBe(true);
		expect(ApiControllerPathIsExactInstant(columnType, precision)).toBe(false);
	});

	it.each([
		["timestamptz", 0],
		["timestamptz", 3],
		["timestamptz", 7],
		["datetime", undefined],
		["datetime", 3],
		["datetime", 7],
		["timestamp", 6],
		["timestamp without time zone", undefined],
		["datetime2", 6],
		["datetimeoffset", 6],
		["datetimeoffset", undefined],
		[undefined, 6],
	])("does not match the millisecond of a %s column with precision %s", (columnType: string | undefined, precision: number | undefined) => {
		expect(ApiControllerPathIsMillisecondRange(columnType, precision)).toBe(false);
	});
});

describe("ApiControllerPathWhere on a millisecond range field", () => {
	it("matches the half-open millisecond the path names", () => {
		const where: Record<string, unknown> = buildRangeWhere(INSTANT);
		const range: FindOperator<unknown> = where.createdAt as FindOperator<unknown>;
		const [lower, upper]: [FindOperator<Date>, FindOperator<Date>] = range.value as [FindOperator<Date>, FindOperator<Date>];

		expect(where.id).toBe("a");
		expect(range.type).toBe("and");
		expect(lower.type).toBe("moreThanOrEqual");
		expect(lower.value.toISOString()).toBe(INSTANT);
		expect(upper.type).toBe("lessThan");
		expect(upper.value.toISOString()).toBe("2026-03-29T01:02:03.457Z");
	});

	it("reads the path text when a pipe converted the value to a Date", () => {
		const where: Record<string, unknown> = ApiControllerPathWhere({ createdAt: new Date(INSTANT), id: "a" } as never, MAPPINGS, new Set<string>(["createdAt"]), { createdAt: INSTANT, id: "a" }, new Set<string>(["createdAt"])) as Record<string, unknown>;

		expect(((where.createdAt as FindOperator<unknown>).value as [FindOperator<Date>, FindOperator<Date>])[0].value.toISOString()).toBe(INSTANT);
	});

	it("keeps the exact instant of a field outside the range set", () => {
		const where: Record<string, unknown> = ApiControllerPathWhere({ createdAt: INSTANT, id: "a" } as never, MAPPINGS, new Set<string>(["createdAt"]), { createdAt: INSTANT, id: "a" }, new Set<string>()) as Record<string, unknown>;

		expect(where.createdAt).toEqual(new Date(INSTANT));
	});

	it.each([["2026-03-29T01:02:03.456789Z"], ["2026-03-29T01:02:03.4560Z"], ["2026-03-29T01:02:03Z"], ["2026-03-29T04:02:03.456+03:00"], ["2026-03-29T01:02:03.456"], ["2026-02-30T01:02:03.456Z"], ["0000-01-01T00:00:00.000Z"], ["garbage"], [1_774_746_123_456]])("refuses %s with the codes-only path refusal", (value: unknown) => {
		expect(() => buildRangeWhere(value)).toThrow(BadRequestException);
		expect(() => buildRangeWhere(value)).toThrow("PARAMETERS_NOT_VALID");
	});

	describe("compiled by TypeORM", () => {
		let dataSource: DataSource;

		beforeAll(async () => {
			dataSource = new DataSource({ database: ":memory:", entities: [MillisecondRangeRowEntity], synchronize: true, type: "better-sqlite3" });
			await dataSource.initialize();
		});

		afterAll(async () => {
			await dataSource.destroy();
		});

		it("binds both bounds as parameters, in the UTC text SQLite stores, so no path text reaches the SQL", () => {
			const [sql, parameters]: [string, Array<unknown>] = dataSource
				.getRepository(MillisecondRangeRowEntity)
				.createQueryBuilder("row")
				.setFindOptions({ where: buildRangeWhere(INSTANT) })
				.getQueryAndParameters();

			expect(sql).toMatch(/"row"\."createdAt" >= \? AND "row"\."createdAt" < \?/u);
			expect(sql).not.toContain("2026");
			expect(parameters).toEqual(["a", "2026-03-29 01:02:03.456", "2026-03-29 01:02:03.457"]);
		});
	});
});
