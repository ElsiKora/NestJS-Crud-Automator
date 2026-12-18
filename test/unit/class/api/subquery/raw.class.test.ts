import type { IApiAuthorizationIamDialect } from "@interface/class/api/authorization";
import type { TApiAuthorizationIamPredicate } from "@type/class/api/authorization/iam";
import type { FindOperator, RelationMetadata } from "typeorm";

import { ApiSubqueryRaw } from "@class/api/subquery";
import { EApiAuthorizationIamColumnFamily, EApiAuthorizationIamDialect, EApiAuthorizationIamPredicateComparison, EApiAuthorizationIamPredicateKind, EApiAuthorizationIamPredicateOperator } from "@enum/class/authorization";
import { createIamLowerer, createIamLowererColumn } from "@test/unit/class/api/authorization/iam/fixture/lowerer";
import { FindOperator as TypeOrmFindOperator, Raw } from "typeorm";
import { describe, expect, it } from "vitest";

const POSTGRES: IApiAuthorizationIamDialect = { driverType: "postgres", type: EApiAuthorizationIamDialect.POSTGRES };

describe("ApiSubqueryRaw", () => {
	it("tells a bound the library wrote from its other raws and from any raw it did not write", () => {
		const sql = (alias: string): string => `${alias} >= :start`;

		expect(ApiSubqueryRaw.isBound(ApiSubqueryRaw.createBound(sql, { start: 1 }))).toBe(true);
		expect(ApiSubqueryRaw.isBound(ApiSubqueryRaw.create((alias: string): string => `${alias} > 1`, {}))).toBe(false);
		expect(ApiSubqueryRaw.isBound(Raw((alias: string): string => `${alias} >= :start`))).toBe(false);
		expect(ApiSubqueryRaw.isBound({ getSql: sql, type: "raw" })).toBe(false);
		expect(ApiSubqueryRaw.isLibraryRaw(ApiSubqueryRaw.createBound(sql, {}).getSql)).toBe(true);
	});

	it("reads where a correlated subquery starts, also from a copy of its operator", () => {
		const correlation = { relation: {} as RelationMetadata, withBounds: (): FindOperator<unknown> => Raw(() => "TRUE") };
		const operator: FindOperator<unknown> = ApiSubqueryRaw.createCorrelated((): string => "EXISTS (SELECT 1)", {}, correlation);
		const copy: FindOperator<unknown> = new TypeOrmFindOperator("raw", operator.value, operator.useParameter, operator.multipleParameters, operator.getSql, operator.objectLiteralParameters);

		expect(ApiSubqueryRaw.readCorrelation(operator)).toBe(correlation);
		expect(ApiSubqueryRaw.readCorrelation(copy)).toBe(correlation);
		expect(ApiSubqueryRaw.readCorrelation(ApiSubqueryRaw.create((): string => "EXISTS (SELECT 1)", {}))).toBeUndefined();
		expect(ApiSubqueryRaw.readCorrelation("EXISTS (SELECT 1)")).toBeUndefined();
	});

	it("marks an IAM date comparison and the range of an equal instant as bounds, but not an inequality, which also holds for other values", () => {
		const lower = (operator: EApiAuthorizationIamPredicateOperator): unknown => {
			const predicate: TApiAuthorizationIamPredicate = { column: createIamLowererColumn("code", { family: EApiAuthorizationIamColumnFamily.DATE, type: "timestamptz" }), comparison: EApiAuthorizationIamPredicateComparison.DATE, kind: EApiAuthorizationIamPredicateKind.COMPARE, operator, value: "2024-01-15T10:00:00.000Z" };
			const { branches } = createIamLowerer(POSTGRES).lower<Record<string, unknown>>(predicate, 128) as { branches?: Array<Record<string, unknown>> };

			return branches?.[0]?.code;
		};

		for (const operator of [EApiAuthorizationIamPredicateOperator.EQUAL, EApiAuthorizationIamPredicateOperator.GREATER_THAN, EApiAuthorizationIamPredicateOperator.GREATER_THAN_EQUAL, EApiAuthorizationIamPredicateOperator.LESS_THAN, EApiAuthorizationIamPredicateOperator.LESS_THAN_EQUAL]) {
			expect(ApiSubqueryRaw.isBound(lower(operator)), operator).toBe(true);
		}

		expect(ApiSubqueryRaw.isBound(lower(EApiAuthorizationIamPredicateOperator.NOT_EQUAL))).toBe(false);
	});
});
