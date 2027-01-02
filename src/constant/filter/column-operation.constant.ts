import { AUTHORIZATION_IAM_COLUMN_FAMILY_CONSTANT } from "@constant/class/authorization/column-family-iam.constant";
import { EApiAuthorizationIamColumnFamily } from "@enum/class/authorization";
import { EApiPropertyDescribeType } from "@enum/decorator/api";
import { EFilterOperation, EFilterOperationBoolean, EFilterOperationDate, EFilterOperationEnum, EFilterOperationNumber, EFilterOperationObject, EFilterOperationRelation, EFilterOperationString, EFilterOperationUuid } from "@enum/filter";

// Operations a route without a typed filter publishes for each described kind.
const KIND_OPERATIONS: Readonly<Record<EApiPropertyDescribeType, ReadonlyArray<EFilterOperation>>> = Object.freeze({
	[EApiPropertyDescribeType.BOOLEAN]: Object.freeze(Object.values(EFilterOperationBoolean) as unknown as Array<EFilterOperation>),
	[EApiPropertyDescribeType.DATE]: Object.freeze(Object.values(EFilterOperationDate) as unknown as Array<EFilterOperation>),
	[EApiPropertyDescribeType.ENUM]: Object.freeze(Object.values(EFilterOperationEnum) as unknown as Array<EFilterOperation>),
	[EApiPropertyDescribeType.NUMBER]: Object.freeze(Object.values(EFilterOperationNumber) as unknown as Array<EFilterOperation>),
	[EApiPropertyDescribeType.OBJECT]: Object.freeze(Object.values(EFilterOperationObject) as unknown as Array<EFilterOperation>),
	[EApiPropertyDescribeType.RELATION]: Object.freeze(Object.values(EFilterOperationRelation) as unknown as Array<EFilterOperation>),
	[EApiPropertyDescribeType.STRING]: Object.freeze(Object.values(EFilterOperationString) as unknown as Array<EFilterOperation>),
	[EApiPropertyDescribeType.UUID]: Object.freeze(Object.values(EFilterOperationUuid) as unknown as Array<EFilterOperation>),
});

// Column types PostgreSQL has no equality for, so no value compares with them.
const INCOMPARABLE_TYPES: ReadonlySet<unknown> = new Set<unknown>(["json", "jsonpath", "polygon", "xml"]);

// Relation kinds, which stand for the column type of a relation property.
const RELATION_TYPES: ReadonlySet<unknown> = new Set<unknown>(["many-to-many", "many-to-one", "one-to-many", "one-to-one"]);

// Operations that compile to LIKE or ILIKE, which PostgreSQL defines for text only.
const TEXT_SEARCH_OPERATIONS: ReadonlySet<EFilterOperation> = new Set<EFilterOperation>([EFilterOperation.CONT, EFilterOperation.CONTL, EFilterOperation.ENDS, EFilterOperation.ENDSL, EFilterOperation.EQL, EFilterOperation.EXCL, EFilterOperation.EXCLL, EFilterOperation.INL, EFilterOperation.NEL, EFilterOperation.NOTINL, EFilterOperation.STARTS, EFilterOperation.STARTSL]);

// Column types the database stores as text: the text family, and the types TypeORM or the driver writes as one text.
const TEXT_STORED_TYPES: ReadonlySet<unknown> = new Set<unknown>([...[...AUTHORIZATION_IAM_COLUMN_FAMILY_CONSTANT.TYPES].filter(([, family]: [unknown, EApiAuthorizationIamColumnFamily]): boolean => family === EApiAuthorizationIamColumnFamily.TEXT).map(([type]: [unknown, EApiAuthorizationIamColumnFamily]): unknown => type), "native character", "set", "simple-array", "simple-json", "varying character"]);

export const FILTER_COLUMN_OPERATION_CONSTANT: {
	readonly INCOMPARABLE_TYPES: ReadonlySet<unknown>;
	readonly KIND_OPERATIONS: Readonly<Record<EApiPropertyDescribeType, ReadonlyArray<EFilterOperation>>>;
	readonly RELATION_TYPES: ReadonlySet<unknown>;
	readonly TEXT_SEARCH_OPERATIONS: ReadonlySet<EFilterOperation>;
	readonly TEXT_STORED_TYPES: ReadonlySet<unknown>;
} = Object.freeze({
	INCOMPARABLE_TYPES,
	KIND_OPERATIONS,
	RELATION_TYPES,
	TEXT_SEARCH_OPERATIONS,
	TEXT_STORED_TYPES,
});
