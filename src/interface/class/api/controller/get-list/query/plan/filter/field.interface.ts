import type { EApiControllerGetListQueryFilterMissingBehavior, EApiPropertyDescribeType } from "@enum/decorator/api";
import type { EFilterOperation } from "@enum/filter";
import type { IApiControllerGetListQueryPlanCondition } from "@interface/class/api/controller/get-list/query/plan/condition.interface";
import type { IApiControllerGetListQueryPlanFilterRelation } from "@interface/class/api/controller/get-list/query/plan/filter/relation";
import type { TApiPropertyDescribeProperties } from "@type/decorator/api/property";

export interface IApiControllerGetListQueryPlanFilterField {
	allowedOperations: ReadonlyArray<EFilterOperation>;
	/** TypeORM type of the filtered column, as `IApiEntityColumn.type` holds it; a value of a signed 64-bit integer column is checked for that range, and a text search needs a type that stores text. */
	columnType?: unknown;
	defaultCondition?: IApiControllerGetListQueryPlanCondition;
	/** Whether the column is an array, which only takes the operations without a value. */
	isArrayColumn?: boolean;
	isEnabled: boolean;
	isNullable: boolean;
	/** Whether the column stores one signed 64-bit integer, so its values held as text compare as numbers. */
	isSignedBigIntColumn?: boolean;
	/** Most values a membership operator of this field takes; the global limit when left out. */
	maxValues?: number;
	metadata: Readonly<TApiPropertyDescribeProperties>;
	missingBehavior: EApiControllerGetListQueryFilterMissingBehavior;
	path: string;
	/** What the field crosses when it compiles to a correlated subquery. A one-hop to-one field without fixed conditions has none and stays a join. */
	relationFilter?: IApiControllerGetListQueryPlanFilterRelation;
	type: EApiPropertyDescribeType;
}
