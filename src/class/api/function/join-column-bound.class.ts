import type { IApiSubqueryRawBound, IApiSubqueryRawCorrelation } from "@interface/class/api/subquery/raw";
import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { Driver, EntityMetadata, FindOperator, RelationMetadata, ValueTransformer } from "typeorm";

import { ApiSubqueryRaw } from "@class/api/subquery";
import { And, Equal, InstanceChecker, IsNull, Or } from "typeorm";

// A relation over one join column needs no copy: the database carries the equality of the join itself.
const JOIN_COLUMN_BOUND_MIN_JOIN_COLUMNS: number = 2;

// TypeORM operators that compare a column only with constants: equality, the order comparisons, a range and IN.
const JOIN_COLUMN_BOUND_OPERATOR_TYPES: ReadonlySet<string> = new Set<string>(["between", "equal", "in", "lessThan", "lessThanOrEqual", "moreThan", "moreThanOrEqual"]);

// What each entity's join columns tie: the property of a row column that is a join column of a composite owning to-one relation, and the columns it references.
const JOIN_COLUMN_BOUND_TIES: WeakMap<EntityMetadata, ReadonlyMap<string, ReadonlyArray<IJoinColumnTie>>> = new WeakMap<EntityMetadata, ReadonlyMap<string, ReadonlyArray<IJoinColumnTie>>>();

interface IJoinColumnTie {
	referencedColumn: TTypeOrmColumnMetadata;
	relation: RelationMetadata;
}

/**
 * Passes the constant bounds of a row on the join columns of a composite owning to-one relation on to the columns
 * those join columns reference, in every condition that joins that relation's target. A partitioned target, such as a
 * ledger partitioned by the day of a `createdAt` that is part of its key, is then pruned by the bound the row states,
 * which the database cannot derive from a range on the other side of a join.
 *
 * The tie comes from the mapping metadata alone: the relation's join columns and the columns they reference, and only
 * where both sides store a value the same way: one normalized type, length, precision, scale, character set, collation,
 * array flag, sign and value transformer. TypeORM gives a join column the type of the column it references, but not
 * the rest: a range under one collation orders text otherwise under another, and a transformer may store another value
 * than the one the where names, so such a copy could drop rows and is not made. A copy
 * keeps the rows the query matches: in an `EXISTS` subquery the joined row has the bound value, and on a joined
 * relation the copy is `bound OR IS NULL`, which also holds when no related row joins.
 *
 * Branches of an OR share one join, so a branch that does not name the relation would leave it unbounded for all of
 * them. When one branch joins a relation that TypeORM joins with INNER, and every branch bounds it, each branch
 * carries its copy. A LEFT join gets none: PostgreSQL does not push such a condition below it.
 */
export class ApiFunctionJoinColumnBound {
	/**
	 * Copies the bounds of each where branch onto the joined columns its join columns reference.
	 * @param {EntityMetadata} metadata - Metadata of the entity the where filters.
	 * @param {unknown} where - Where as TypeORM find options take it: a branch or an array of branches.
	 * @param {boolean} [isDeletedIncluded] - Whether the read includes soft-deleted rows, which makes TypeORM join a required target that has a delete date with INNER.
	 * @returns {unknown} The where itself when no bound passes on, otherwise a copy with the bounds added.
	 */
	public static propagate(metadata: EntityMetadata, where: unknown, isDeletedIncluded: boolean = false): unknown {
		if (Array.isArray(where)) {
			const branches: ReadonlyArray<unknown> = this.boundEveryBranch(
				metadata,
				where.map((branch: unknown): unknown => this.propagate(metadata, branch)),
				isDeletedIncluded,
			);

			return branches.some((branch: unknown, index: number): boolean => branch !== where[index]) ? branches : where;
		}

		if (!this.isBranch(where)) {
			return where;
		}

		const bounds: ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>> = this.readBounds(metadata, where);
		const propagated: Record<string, unknown> = {};
		let isChanged: boolean = false;

		for (const key in where) {
			const condition: unknown = where[key];
			const relation: RelationMetadata | undefined = metadata.findRelationWithPropertyPath(key);
			let next: unknown = condition;

			// TypeORM makes no join for a relation condition without a defined key, so a bound added to one would make it.
			if (relation && this.isBranch(condition)) {
				next = this.isJoining(where, relation) ? this.addJoinedBounds(this.propagate(relation.inverseEntityMetadata, condition), bounds.get(relation)) : condition;
			} else if (bounds.size > 0) {
				next = this.addSubqueryBounds(condition, bounds);
			}

			propagated[key] = next;
			isChanged ||= next !== condition;
		}

		return isChanged ? propagated : where;
	}

	/**
	 * Adds bounds to the condition on a joined relation, each as `bound OR IS NULL` on the referenced column, ANDed with what the condition says of that column.
	 * @param {unknown} condition - Condition on the relation, a where branch of its target.
	 * @param {ReadonlyArray<IApiSubqueryRawBound> | undefined} bounds - Bounds the row passes on to that relation.
	 * @returns {unknown} The condition itself without bounds, otherwise a copy with them.
	 */
	private static addJoinedBounds(condition: unknown, bounds: ReadonlyArray<IApiSubqueryRawBound> | undefined): unknown {
		if (!bounds?.length || !this.isBranch(condition)) {
			return condition;
		}

		const bounded: Record<string, unknown> = {};

		for (const key in condition) {
			bounded[key] = condition[key];
		}

		for (const { column, condition: bound } of bounds) {
			const copy: FindOperator<unknown> = Or(this.toOperator(bound), IsNull());
			const existing: unknown = bounded[column.propertyPath];

			bounded[column.propertyPath] = existing === undefined ? copy : And(this.toOperator(existing), copy);
		}

		return bounded;
	}

	/**
	 * Adds bounds to the library's correlated subqueries that start at a relation the bounds tie, alone or in an `And`.
	 * @param {unknown} condition - Condition of the branch.
	 * @param {ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>>} bounds - Bounds per relation.
	 * @returns {unknown} The condition itself when no subquery takes a bound, otherwise a copy.
	 */
	private static addSubqueryBounds(condition: unknown, bounds: ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>>): unknown {
		const correlation: IApiSubqueryRawCorrelation | undefined = ApiSubqueryRaw.readCorrelation(condition);

		if (correlation) {
			const relationBounds: ReadonlyArray<IApiSubqueryRawBound> | undefined = bounds.get(correlation.relation);

			return relationBounds ? correlation.withBounds(relationBounds) : condition;
		}

		if (!InstanceChecker.isFindOperator(condition) || condition.type !== "and" || !Array.isArray(condition.value)) {
			return condition;
		}

		const children: Array<unknown> = condition.value as Array<unknown>;
		const next: Array<unknown> = children.map((child: unknown): unknown => this.addSubqueryBounds(child, bounds));

		return next.some((child: unknown, index: number): boolean => child !== children[index]) ? And(...next.map((child: unknown): FindOperator<unknown> => this.toOperator(child))) : condition;
	}

	/**
	 * Adds the bounds of a relation that one branch of an OR joins with INNER to the branches that do not name it, when every branch bounds that relation.
	 * A value list (`In`) is not copied there: it may bind thousands of keys a second time and prunes little.
	 * @param {EntityMetadata} metadata - Metadata of the entity the where filters.
	 * @param {ReadonlyArray<unknown>} branches - Branches of the OR, each with its own bounds passed on.
	 * @param {boolean} isDeletedIncluded - Whether the read includes soft-deleted rows.
	 * @returns {ReadonlyArray<unknown>} The branches themselves when no relation qualifies, otherwise with copies of those that got a bound.
	 */
	private static boundEveryBranch(metadata: EntityMetadata, branches: ReadonlyArray<unknown>, isDeletedIncluded: boolean): ReadonlyArray<unknown> {
		const bounds: ReadonlyArray<ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>>> = branches.map((branch: unknown): ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>> => (this.isBranch(branch) ? this.readBounds(metadata, branch, false) : new Map<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>>()));
		const relations: ReadonlyArray<RelationMetadata> = [...(bounds[0]?.keys() ?? [])].filter((relation: RelationMetadata): boolean => this.isInnerJoined(relation, isDeletedIncluded) && bounds.every((branchBounds: ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>>): boolean => branchBounds.has(relation)) && branches.some((branch: unknown): boolean => this.isJoining(branch, relation)));

		if (relations.length === 0) {
			return branches;
		}

		return branches.map((branch: unknown, index: number): unknown => {
			const unnamed: ReadonlyArray<RelationMetadata> = this.isBranch(branch) ? relations.filter((relation: RelationMetadata): boolean => !(relation.propertyPath in branch)) : [];

			if (!this.isBranch(branch) || unnamed.length === 0) {
				return branch;
			}

			const bounded: Record<string, unknown> = {};

			for (const key in branch) {
				bounded[key] = branch[key];
			}

			for (const relation of unnamed) {
				bounded[relation.propertyPath] = this.addJoinedBounds({}, bounds[index]?.get(relation));
			}

			return bounded;
		});
	}

	/**
	 * Tells whether a bound holds a value list, alone or in an `And`: an `In`, or a library `Raw` that binds a list, as an IAM policy writes one.
	 * @param {unknown} condition - Bound of a column.
	 * @returns {boolean} Whether it holds one.
	 */
	private static hasList(condition: unknown): boolean {
		return InstanceChecker.isFindOperator(condition) && (condition.type === "in" || Object.values(condition.objectLiteralParameters ?? {}).some((parameter: unknown): boolean => Array.isArray(parameter)) || (condition.type === "and" && Array.isArray(condition.value) && (condition.value as Array<unknown>).some((child: unknown): boolean => this.hasList(child))));
	}

	/**
	 * Tells whether a condition compares its column only with constants, so it holds for any column with the same value.
	 * @param {unknown} condition - Condition of a column.
	 * @returns {boolean} Whether it is a plain value, an equality, an order comparison, a range, an IN, a library bound or an AND of them.
	 */
	private static isBound(condition: unknown): boolean {
		if (condition === null || condition === undefined) {
			return false;
		}

		if (condition instanceof Date) {
			return true;
		}

		if (!InstanceChecker.isFindOperator(condition)) {
			return typeof condition !== "object" && typeof condition !== "function";
		}

		if (condition.type === "and") {
			return Array.isArray(condition.value) && condition.value.length > 0 && (condition.value as Array<unknown>).every((child: unknown): boolean => this.isBound(child));
		}

		return JOIN_COLUMN_BOUND_OPERATOR_TYPES.has(condition.type) || ApiSubqueryRaw.isBound(condition);
	}

	/**
	 * Tells whether a value is a where branch: a plain object, not an operator, an array or a value.
	 * @param {unknown} value - Value of a where key.
	 * @returns {boolean} Whether it is a branch.
	 */
	private static isBranch(value: unknown): value is Record<string, unknown> {
		return typeof value === "object" && value !== null && !Array.isArray(value) && !InstanceChecker.isFindOperator(value) && !(value instanceof Date);
	}

	/**
	 * Tells whether TypeORM joins a relation of the read entity with INNER: its join columns are required and its target loses no soft-deleted row.
	 * @param {RelationMetadata} relation - Owning to-one relation of the entity.
	 * @param {boolean} isDeletedIncluded - Whether the read includes soft-deleted rows.
	 * @returns {boolean} Whether the join is an INNER one.
	 */
	private static isInnerJoined(relation: RelationMetadata, isDeletedIncluded: boolean): boolean {
		return !relation.embeddedMetadata && !relation.isNullable && (isDeletedIncluded || !relation.inverseEntityMetadata.deleteDateColumn);
	}

	/**
	 * Tells whether a branch makes TypeORM join a relation: it holds a condition on the related entity with at least one defined key.
	 * @param {unknown} branch - Where branch.
	 * @param {RelationMetadata} relation - Relation of the entity.
	 * @returns {boolean} Whether the branch joins it.
	 */
	private static isJoining(branch: unknown, relation: RelationMetadata): boolean {
		const condition: unknown = this.isBranch(branch) ? branch[relation.propertyPath] : undefined;

		return this.isBranch(condition) && Object.values(condition).some((value: unknown): boolean => value !== undefined);
	}

	/**
	 * Tells whether two columns store a value the same way, so a bound on one means the same on the other.
	 * @param {Driver} driver - Driver of the entity's DataSource, which names the database type of each column.
	 * @param {TTypeOrmColumnMetadata} column - Join column of the row.
	 * @param {TTypeOrmColumnMetadata} referenced - Column it references.
	 * @returns {boolean} Whether type, length, precision, scale, character set, collation, array flag, sign and value transformer agree.
	 */
	private static isSameStorage(driver: Driver, column: TTypeOrmColumnMetadata, referenced: TTypeOrmColumnMetadata): boolean {
		return driver.normalizeType(column) === driver.normalizeType(referenced) && column.length === referenced.length && (column.precision ?? undefined) === (referenced.precision ?? undefined) && column.scale === referenced.scale && column.charset === referenced.charset && column.collation === referenced.collation && column.isArray === referenced.isArray && column.unsigned === referenced.unsigned && this.isSameTransformer(column.transformer, referenced.transformer);
	}

	/**
	 * Tells whether two columns convert their values with the same transformers, the same objects in the same order.
	 * @param {ValueTransformer | Array<ValueTransformer> | undefined} transformer - Transformer of one column.
	 * @param {ValueTransformer | Array<ValueTransformer> | undefined} other - Transformer of the other.
	 * @returns {boolean} Whether both have none, or the same ones.
	 */
	private static isSameTransformer(transformer: Array<ValueTransformer> | undefined | ValueTransformer, other: Array<ValueTransformer> | undefined | ValueTransformer): boolean {
		const list: ReadonlyArray<ValueTransformer> = transformer === undefined ? [] : [transformer].flat();
		const otherList: ReadonlyArray<ValueTransformer> = other === undefined ? [] : [other].flat();

		return list.length === otherList.length && list.every((item: ValueTransformer, index: number): boolean => item === otherList[index]);
	}

	/**
	 * Reads the constant bounds a branch states on join columns, by the relation they pass on to.
	 * @param {EntityMetadata} metadata - Metadata of the entity the branch filters.
	 * @param {Record<string, unknown>} branch - Where branch.
	 * @param {boolean} [isListIncluded] - Whether a value list (`In`) counts as a bound.
	 * @returns {ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>>} Bounds per relation, on the columns the join columns reference.
	 */
	private static readBounds(metadata: EntityMetadata, branch: Record<string, unknown>, isListIncluded: boolean = true): ReadonlyMap<RelationMetadata, ReadonlyArray<IApiSubqueryRawBound>> {
		const ties: ReadonlyMap<string, ReadonlyArray<IJoinColumnTie>> = this.readTies(metadata);
		const bounds: Map<RelationMetadata, Array<IApiSubqueryRawBound>> = new Map<RelationMetadata, Array<IApiSubqueryRawBound>>();

		// TypeORM reads every enumerable key of a where branch, inherited ones included.
		for (const key in branch) {
			const condition: unknown = branch[key];

			if (!this.isBound(condition) || (!isListIncluded && this.hasList(condition))) {
				continue;
			}

			for (const { referencedColumn, relation } of ties.get(key) ?? []) {
				bounds.set(relation, [...(bounds.get(relation) ?? []), { column: referencedColumn, condition }]);
			}
		}

		return bounds;
	}

	/**
	 * Reads, once per entity, the row columns that are join columns of a composite owning to-one relation.
	 * A join column ties only when the entity maps it as its own column, so a where can bound it by that property, and when it stores a value as the column it references does.
	 * @param {EntityMetadata} metadata - Metadata of the entity.
	 * @returns {ReadonlyMap<string, ReadonlyArray<IJoinColumnTie>>} The ties by property path of the row column.
	 */
	private static readTies(metadata: EntityMetadata): ReadonlyMap<string, ReadonlyArray<IJoinColumnTie>> {
		const cached: ReadonlyMap<string, ReadonlyArray<IJoinColumnTie>> | undefined = JOIN_COLUMN_BOUND_TIES.get(metadata);

		if (cached) {
			return cached;
		}

		const ties: Map<string, Array<IJoinColumnTie>> = new Map<string, Array<IJoinColumnTie>>();
		const { driver }: { driver: Driver } = metadata.dataSource;

		for (const relation of metadata.relations) {
			if (!(relation.isManyToOne || relation.isOneToOneOwner) || relation.joinColumns.length < JOIN_COLUMN_BOUND_MIN_JOIN_COLUMNS) {
				continue;
			}

			for (const joinColumn of relation.joinColumns) {
				const { referencedColumn }: TTypeOrmColumnMetadata = joinColumn;

				if (!referencedColumn || referencedColumn.isVirtual || referencedColumn.embeddedMetadata || joinColumn.isVirtual || joinColumn.embeddedMetadata || joinColumn.propertyPath === relation.propertyPath || !this.isSameStorage(driver, joinColumn, referencedColumn)) {
					continue;
				}

				ties.set(joinColumn.propertyPath, [...(ties.get(joinColumn.propertyPath) ?? []), { referencedColumn, relation }]);
			}
		}

		JOIN_COLUMN_BOUND_TIES.set(metadata, ties);

		return ties;
	}

	/**
	 * Wraps a plain value in an equality, so it can stand in a composed operator.
	 * @param {unknown} condition - Plain value or find operator.
	 * @returns {FindOperator<unknown>} The operator.
	 */
	private static toOperator(condition: unknown): FindOperator<unknown> {
		return InstanceChecker.isFindOperator(condition) ? (condition as FindOperator<unknown>) : Equal<unknown>(condition);
	}
}
