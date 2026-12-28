import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { EntityMetadata } from "typeorm";

/**
 * Lists the column sets that identify at most one row of an entity: its primary key, its unique constraints and its unique indexes over whole rows.
 * A deferrable constraint may be broken until its transaction ends, a partial index says nothing about the rows it leaves out, and TypeORM does not create an index with `synchronize: false`, so none of them counts.
 * On CockroachDB only the primary key counts, because TypeORM turns a unique index there into a unique constraint and drops the condition of a partial one.
 * @param {EntityMetadata} metadata - Metadata of the entity.
 * @returns {ReadonlyArray<ReadonlyArray<TTypeOrmColumnMetadata>>} The columns of each key, the primary key first.
 */
export function DatabaseTypeOrmGetWholeKeys(metadata: EntityMetadata): ReadonlyArray<ReadonlyArray<TTypeOrmColumnMetadata>> {
	const primaryKeys: ReadonlyArray<ReadonlyArray<TTypeOrmColumnMetadata>> = metadata.primaryColumns.length > 0 ? [metadata.primaryColumns] : [];

	if (metadata.dataSource.options.type === "cockroachdb") {
		return primaryKeys;
	}

	return [
		...primaryKeys,
		...metadata.uniques.filter((unique: EntityMetadata["uniques"][number]): boolean => unique.deferrable === undefined && unique.columns.length > 0).map((unique: EntityMetadata["uniques"][number]): ReadonlyArray<TTypeOrmColumnMetadata> => unique.columns),
		...metadata.indices.filter((index: EntityMetadata["indices"][number]): boolean => index.isUnique && index.synchronize && !index.where && !index.isNullFiltered && !index.isSparse && index.columns.length > 0).map((index: EntityMetadata["indices"][number]): ReadonlyArray<TTypeOrmColumnMetadata> => index.columns),
	];
}
