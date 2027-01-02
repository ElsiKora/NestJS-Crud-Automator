import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { TTypeOrmRelationMetadataArguments } from "@type/utility/typeorm";
import type { ColumnType } from "typeorm";

export interface IApiEntityColumn<E> {
	/** Whether each row stores an array of values in the column (`array: true`), which PostgreSQL compares as a whole. */
	isArray?: boolean;
	isPrimary: boolean;
	/** False for a column TypeORM leaves out of every query unless asked (`select: false`); unset for a relation property. */
	isSelected?: boolean;
	/** Whether the table stores one signed 64-bit integer in the column: not an array, an unsigned or a computed (`@VirtualColumn`) one, which only share the type name. */
	isSignedBigInt?: boolean;
	/** Type TypeORM gives the column itself when the decorator declares none: `Date` for a creation, update or deletion date, `Number` for a version. */
	managedType?: DateConstructor | NumberConstructor;
	metadata?: Record<string, unknown>;
	name: keyof E;
	/** Declared precision of a column, when its options name one. */
	precision?: null | number;
	relation?: {
		target: IApiBaseEntity;
	};
	/** Column type, or the TypeORM relation type of a relation property. */
	type: ColumnType | TTypeOrmRelationMetadataArguments["relationType"];
}
