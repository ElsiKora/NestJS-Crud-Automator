import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { TTypeOrmJoinAttribute } from "@type/utility/typeorm/join-attribute.type";
import type { EntityMetadata, ObjectLiteral, QueryRunner, RelationMetadata, Repository, SelectQueryBuilder } from "typeorm";

const COUNT_ALIAS: string = "crud_automator_count";
const COUNT_COLUMN: string = "cnt";
const COUNTED_COLUMN: string = "counted";
const COUNTED_KEY_PREFIX: string = "counted_key";

/**
 * Counts the rows of a list only up to a limit, so a large list costs no full count.
 * The count reads a subquery limited to that many rows, which lets the database stop as soon as it has found them.
 */
export class ApiFunctionCappedCount {
	/**
	 * Counts the entities a builder matches, up to a number of rows.
	 * The subquery reads one row per entity: plain rows when every join is proven to-one, else the distinct primary keys, which a to-many join repeats.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {SelectQueryBuilder<E>} builder - Unpaged and unlocked builder of the matching entities, with only the joins that decide them; the count takes it over
	 * @param {number} maximumRows - Rows after which the count stops
	 * @param {QueryRunner} queryRunner - Query runner of the read
	 * @returns {Promise<number>} Count of matching entities, at most `maximumRows`
	 */
	public static async count<E extends ObjectLiteral>(repository: Repository<E>, builder: SelectQueryBuilder<E>, maximumRows: number, queryRunner: QueryRunner): Promise<number> {
		// The default order of the entity goes too: a sorted subquery would read every match before its first row.
		builder.orderBy().setOption("disable-global-order").limit(maximumRows);

		if (builder.expressionMap.joinAttributes.every((join: TTypeOrmJoinAttribute): boolean => this.isToOneJoin(repository, join))) {
			builder.select("1", COUNTED_COLUMN);
		} else {
			this.selectDistinctKeys(repository, builder);
		}

		const result: Record<string, unknown> | undefined = await repository.manager
			.createQueryBuilder(queryRunner)
			.select("COUNT(1)", COUNT_COLUMN)
			.from(`(${builder.getQuery()})`, COUNT_ALIAS)
			.setParameters(builder.getParameters())
			// The builder carries no find options, so a data source that caches every query would cache the total of a read that forbids it.
			.cache(false)
			.getRawOne<Record<string, unknown>>();

		return Number(result?.[COUNT_COLUMN] ?? 0);
	}

	/**
	 * Tells whether a set of columns holds a whole key of an entity, so no two of its rows share their values.
	 * A key is the primary key, a unique constraint checked at once, or a unique index TypeORM creates over every row.
	 * On CockroachDB only the primary key counts, because TypeORM turns a unique index there into a unique constraint and drops the condition of a partial one.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {EntityMetadata} metadata - Entity the columns belong to
	 * @param {ReadonlyArray<TTypeOrmColumnMetadata>} columns - Joined columns of the entity
	 * @returns {boolean} Whether the columns identify at most one row
	 */
	private static holdsKey<E extends ObjectLiteral>(repository: Repository<E>, metadata: EntityMetadata, columns: ReadonlyArray<TTypeOrmColumnMetadata>): boolean {
		// Compared by database name: a table inheritance child and its root hold separate metadata of one column.
		const names: ReadonlySet<string> = new Set<string>(columns.map((column: TTypeOrmColumnMetadata): string => column.databaseName));
		const isKey = (keyColumns: ReadonlyArray<TTypeOrmColumnMetadata>): boolean => keyColumns.length > 0 && keyColumns.every((column: TTypeOrmColumnMetadata): boolean => names.has(column.databaseName));

		if (isKey(metadata.primaryColumns)) {
			return true;
		}

		if (repository.manager.dataSource.options.type === "cockroachdb") {
			return false;
		}

		return metadata.uniques.some((unique: EntityMetadata["uniques"][number]): boolean => !unique.deferrable && isKey(unique.columns)) || metadata.indices.some((index: EntityMetadata["indices"][number]): boolean => index.isUnique && index.synchronize && !index.where && isKey(index.columns));
	}

	/**
	 * Tells from metadata whether a join finds at most one row for every row it hangs off, so it repeats none.
	 * That holds for a to-one relation whose joined columns hold a key of the related table; a relation declared to-one over other columns proves nothing. A view has no constraint behind its key.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {TTypeOrmJoinAttribute} join - Join of the count
	 * @returns {boolean} Whether the join is proven to-one
	 */
	private static isToOneJoin<E extends ObjectLiteral>(repository: Repository<E>, join: TTypeOrmJoinAttribute): boolean {
		const relation: RelationMetadata | undefined = join.relation;

		if (!relation || relation.inverseEntityMetadata.tableType === "view") {
			return false;
		}

		if (relation.isManyToOne || relation.isOneToOneOwner) {
			return this.holdsKey(
				repository,
				relation.inverseEntityMetadata,
				relation.joinColumns.flatMap((column: TTypeOrmColumnMetadata): Array<TTypeOrmColumnMetadata> => (column.referencedColumn ? [column.referencedColumn] : [])),
			);
		}

		// The inverse side joins the foreign key columns the related table holds.
		return relation.isOneToOneNotOwner && this.holdsKey(repository, relation.inverseEntityMetadata, relation.inverseRelation?.joinColumns ?? []);
	}

	/**
	 * Selects the distinct primary keys of the entities.
	 * @template E The entity type
	 * @param {Repository<E>} repository - Repository of the read
	 * @param {SelectQueryBuilder<E>} builder - Builder of the matching entities
	 * @returns {void}
	 */
	private static selectDistinctKeys<E extends ObjectLiteral>(repository: Repository<E>, builder: SelectQueryBuilder<E>): void {
		builder.select([]).distinct(true);

		for (const [index, column] of repository.metadata.primaryColumns.entries()) {
			builder.addSelect(`${builder.escape(builder.alias)}.${builder.escape(column.databaseName)}`, `${COUNTED_KEY_PREFIX}_${String(index)}`);
		}

		// SQL Server limits rows only after an ORDER BY. TypeORM writes ORDER BY (SELECT NULL) when none is given, which SQL Server refuses next to DISTINCT.
		if (repository.manager.dataSource.options.type === "mssql") {
			builder.orderBy(`${COUNTED_KEY_PREFIX}_0`);
		}
	}
}
