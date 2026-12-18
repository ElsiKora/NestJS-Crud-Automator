import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";

/**
 * A constant bound of the row, copied onto a column of the table a correlated subquery starts at.
 */
export interface IApiSubqueryRawBound {
	/** Column of that table the bound applies to: the column a join column of the row references. */
	column: TTypeOrmColumnMetadata;
	/** The bound as the row's where held it: a plain value or a find operator. */
	condition: unknown;
}
