import type { IApiSubqueryRawCorrelation } from "@interface/class/api/subquery/raw";
import type { FindOperator } from "typeorm";

import { InstanceChecker, Raw } from "typeorm";

// The SQL builders of the `Raw` conditions the library writes itself, which a cursor list merges with its keyset predicate.
const API_SUBQUERY_RAW_SQL: WeakSet<object> = new WeakSet<object>();

// The SQL builders of library `Raw` conditions that compare only their column with constants: equality, an order comparison or IN.
const API_SUBQUERY_RAW_BOUND_SQL: WeakSet<object> = new WeakSet<object>();

// The correlated subqueries the library wrote that start at the target of an owning to-one relation of the row.
const API_SUBQUERY_RAW_CORRELATIONS: WeakMap<object, IApiSubqueryRawCorrelation> = new WeakMap<object, IApiSubqueryRawCorrelation>();

/**
 * Writes the `Raw` conditions of the library's own subqueries and tells them from any other raw SQL. A SQL builder is
 * recorded here only when the library wrote it, so nothing a client sends can become one: a client value is never a
 * function, and every value in such a condition is a bound parameter.
 */
export class ApiSubqueryRaw {
	/**
	 * Writes a `Raw` condition and records its SQL builder as one the library wrote.
	 * @param {(columnAlias: string) => string} sql - Builds the condition from the column alias TypeORM passes.
	 * @param {Record<string, unknown>} parameters - Values the condition binds.
	 * @returns {FindOperator<unknown>} The `Raw` operator.
	 */
	public static create(sql: (columnAlias: string) => string, parameters: Record<string, unknown>): FindOperator<unknown> {
		API_SUBQUERY_RAW_SQL.add(sql);

		return Raw(sql, parameters);
	}

	/**
	 * Writes a `Raw` condition that compares only its column with constants, such as `column >= :value` or `column IN (:...values)`.
	 * Such a condition holds for any column of the same type that holds the same value, so it may be copied onto one.
	 * @param {(columnAlias: string) => string} sql - Builds the condition from the column alias TypeORM passes.
	 * @param {Record<string, unknown>} parameters - Values the condition binds.
	 * @returns {FindOperator<unknown>} The `Raw` operator.
	 */
	public static createBound(sql: (columnAlias: string) => string, parameters: Record<string, unknown>): FindOperator<unknown> {
		API_SUBQUERY_RAW_BOUND_SQL.add(sql);

		return this.create(sql, parameters);
	}

	/**
	 * Writes a correlated subquery `Raw` condition and records where it starts, so a constant bound of the row on a join
	 * column of that relation can be added to its first table.
	 * @param {(columnAlias: string) => string} sql - Builds the condition from the column alias TypeORM passes.
	 * @param {Record<string, unknown>} parameters - Values the condition binds.
	 * @param {IApiSubqueryRawCorrelation} correlation - The relation the subquery starts at, and how to add bounds to it.
	 * @returns {FindOperator<unknown>} The `Raw` operator.
	 */
	public static createCorrelated(sql: (columnAlias: string) => string, parameters: Record<string, unknown>, correlation: IApiSubqueryRawCorrelation): FindOperator<unknown> {
		API_SUBQUERY_RAW_CORRELATIONS.set(sql, correlation);

		return this.create(sql, parameters);
	}

	/**
	 * Tells whether a condition is a library `Raw` that compares only its column with constants.
	 * @param {unknown} operator - Condition of a where branch.
	 * @returns {boolean} Whether it was written by `createBound`.
	 */
	public static isBound(operator: unknown): boolean {
		return InstanceChecker.isFindOperator(operator) && operator.type === "raw" && typeof operator.getSql === "function" && API_SUBQUERY_RAW_BOUND_SQL.has(operator.getSql);
	}

	/**
	 * Tells whether a `Raw` SQL builder is one the library wrote.
	 * @param {unknown} sql - The `_getSql` builder of a TypeORM `Raw` operator.
	 * @returns {boolean} Whether the library wrote the builder.
	 */
	public static isLibraryRaw(sql: unknown): boolean {
		return typeof sql === "function" && API_SUBQUERY_RAW_SQL.has(sql);
	}

	/**
	 * Reads where a correlated subquery the library wrote starts.
	 * @param {unknown} operator - Condition of a where branch.
	 * @returns {IApiSubqueryRawCorrelation | undefined} The correlation, or undefined for any other condition.
	 */
	public static readCorrelation(operator: unknown): IApiSubqueryRawCorrelation | undefined {
		// Keyed by the SQL builder, which a copy of the operator keeps.
		return InstanceChecker.isFindOperator(operator) && operator.type === "raw" && typeof operator.getSql === "function" ? API_SUBQUERY_RAW_CORRELATIONS.get(operator.getSql) : undefined;
	}
}
