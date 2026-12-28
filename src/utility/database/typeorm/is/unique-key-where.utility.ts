import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { EntityMetadata, FindOperator } from "typeorm";

import { InstanceChecker } from "typeorm";

const TEXT_COLUMN_TYPE_PATTERN: RegExp = /char|clob|enum|string|text|uuid/iu;

/**
 * Tells whether a where clause can match one row at most: every branch fixes all columns of the same key by equality, to the same values.
 * The key is the primary key, a unique constraint, or a unique index over whole rows. A partial index proves nothing for the rows it leaves out, and a deferrable constraint may be broken until its transaction ends, so neither counts.
 * A key that holds a column of an embedded object is not recognized, and neither is a number for a text column, which MySQL compares with every text that reads as that number.
 * @param {EntityMetadata} metadata - Metadata of the entity the where filters.
 * @param {unknown} where - Where as TypeORM find options take it: a branch or an array of branches.
 * @returns {boolean} Whether the where names one row at most.
 */
export function DatabaseTypeOrmIsUniqueKeyWhere(metadata: EntityMetadata, where: unknown): boolean {
	const branches: ReadonlyArray<unknown> = Array.isArray(where) ? where : [where];

	const keys: ReadonlyArray<ReadonlyArray<TTypeOrmColumnMetadata>> = [
		metadata.primaryColumns,
		...metadata.uniques.filter((unique: EntityMetadata["uniques"][number]): boolean => unique.deferrable === undefined).map((unique: EntityMetadata["uniques"][number]): ReadonlyArray<TTypeOrmColumnMetadata> => unique.columns),
		...metadata.indices.filter((index: EntityMetadata["indices"][number]): boolean => index.isUnique && !index.where && !index.isNullFiltered && !index.isSparse).map((index: EntityMetadata["indices"][number]): ReadonlyArray<TTypeOrmColumnMetadata> => index.columns),
	];

	return (
		branches.length > 0 &&
		keys.some(
			(columns: ReadonlyArray<TTypeOrmColumnMetadata>): boolean =>
				columns.length > 0 &&
				columns.every((column: TTypeOrmColumnMetadata): boolean => {
					const values: ReadonlyArray<unknown> = branches.map((branch: unknown): unknown => (column.embeddedMetadata || typeof branch !== "object" || branch === null ? undefined : readFixedValue((branch as Record<string, unknown>)[column.propertyPath])));

					return values[0] !== undefined && (typeof values[0] === "string" || !(column.type === String || TEXT_COLUMN_TYPE_PATTERN.test(String(column.type)))) && values.every((value: unknown): boolean => value === values[0]);
				}),
		)
	);
}

/**
 * Reads the one value a condition allows its column, as an equality or a conjunction that holds one states it.
 * @param {unknown} condition - Condition of a column.
 * @returns {unknown} The value, a date as its milliseconds, or undefined when the condition states no single value.
 */
function readFixedValue(condition: unknown): unknown {
	if (condition instanceof Date) {
		return condition.getTime();
	}

	if (InstanceChecker.isFindOperator(condition)) {
		const operator: FindOperator<unknown> = condition as FindOperator<unknown>;

		if (operator.type === "equal") {
			return readFixedValue(operator.value);
		}

		return operator.type === "and" && Array.isArray(operator.value) ? (operator.value as Array<unknown>).map((item: unknown): unknown => readFixedValue(item)).find((value: unknown): boolean => value !== undefined) : undefined;
	}

	return ["bigint", "boolean", "number", "string"].includes(typeof condition) ? condition : undefined;
}
