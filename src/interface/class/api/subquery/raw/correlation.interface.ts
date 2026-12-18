import type { IApiSubqueryRawBound } from "@interface/class/api/subquery/raw/bound.interface";
import type { FindOperator, RelationMetadata } from "typeorm";

/**
 * How a correlated `EXISTS` subquery the library wrote starts: at the target of an owning to-one relation of the row.
 */
export interface IApiSubqueryRawCorrelation {
	/** The relation whose join columns tie the subquery's first table to the row. */
	relation: RelationMetadata;
	/** Writes the same subquery with the bounds added to its first table. */
	withBounds: (bounds: ReadonlyArray<IApiSubqueryRawBound>) => FindOperator<unknown>;
}
