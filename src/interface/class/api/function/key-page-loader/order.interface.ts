import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { RelationMetadata } from "typeorm";

/**
 * One column the key page sorts by: a column of the read entity, or a column at the end of a path of to-one relations.
 */
export interface IApiFunctionKeyPageLoaderOrder {
	/** Column that holds the sorted value, of the read entity or of the last relation's target. */
	column: TTypeOrmColumnMetadata;
	/** Sort direction. */
	direction: "ASC" | "DESC";
	/** Where nulls sort, when the find order names it. */
	nulls?: "NULLS FIRST" | "NULLS LAST";
	/** To-one relations from the read entity to the column, in path order; empty for a column of the read entity. */
	relations: ReadonlyArray<RelationMetadata>;
}
