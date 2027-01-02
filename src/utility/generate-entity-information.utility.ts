import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiEntity, IApiEntityColumn } from "@interface/entity";
import type { Type } from "@nestjs/common";
import type { TApiEntityReference } from "@type/api-entity-reference.type";
import type { TMetadataStorageTarget } from "@type/class";
import type { TTypeOrmColumnMetadataArguments, TTypeOrmRelationMetadataArguments, TTypeOrmTableMetadataArguments } from "@type/utility/typeorm";

import { MetadataStorage } from "@class/metadata-storage.class";
import { ErrorException } from "@utility/error/exception.utility";
import { GetClassHierarchy } from "@utility/get/class-hierarchy.utility";
import { IsBigIntColumnType } from "@utility/is/bigint-column-type.utility";
import { ResolveMetadataTarget } from "@utility/resolve/metadata-target.utility";
import { DefaultNamingStrategy, getMetadataArgsStorage } from "typeorm";

// Column modes whose type TypeORM takes from the driver when the decorator declares none.
const MANAGED_COLUMN_TYPES: ReadonlyMap<string, DateConstructor | NumberConstructor> = new Map<string, DateConstructor | NumberConstructor>([
	["createDate", Date],
	["deleteDate", Date],
	["updateDate", Date],
	["version", Number],
]);

/**
 * Generates metadata information about an entity including columns, table name, and primary key
 * @param {TApiEntityReference} entity - The entity to generate information for
 * @returns {IApiEntity<E>} The generated entity information object
 * @template E - The entity type
 */
export function GenerateEntityInformation<E>(entity: TApiEntityReference): IApiEntity<E> {
	const metadataTarget: TMetadataStorageTarget = ResolveMetadataTarget(entity);

	const tableName: string = ((): string => {
		const table: TTypeOrmTableMetadataArguments | undefined = getMetadataArgsStorage().tables.find(({ target }: TTypeOrmTableMetadataArguments): boolean => target === metadataTarget);

		if (!table) {
			throw ErrorException(`Table for entity ${String(entity.name)} not found in metadata storage`);
		}

		if (table.type !== "entity-child") {
			return new DefaultNamingStrategy().tableName(entity.name ?? "UnknownResource", table.name);
		}

		for (const ancestor of GetClassHierarchy(table.target).slice(1)) {
			const parentTable: TTypeOrmTableMetadataArguments | undefined = getMetadataArgsStorage().tables.find(({ target }: TTypeOrmTableMetadataArguments): boolean => target === ancestor);

			if (parentTable && parentTable.type !== "entity-child") {
				return new DefaultNamingStrategy().tableName(ancestor.name, parentTable.name);
			}
		}

		throw ErrorException(`Table inheritance root for child entity ${String(entity.name)} not found in metadata storage`);
	})();

	const storage: MetadataStorage = MetadataStorage.getInstance();
	const entityHierarchy: Array<Type<unknown>> = GetClassHierarchy(metadataTarget);
	const columnList: Array<TTypeOrmColumnMetadataArguments> = getMetadataArgsStorage().filterColumns(entityHierarchy);
	const relationList: Array<TTypeOrmRelationMetadataArguments> = getMetadataArgsStorage().filterRelations(entityHierarchy);

	const entityColumns: Array<IApiEntityColumn<E>> = [
		...columnList.map(({ mode, options, propertyName }: TTypeOrmColumnMetadataArguments) => {
			const metadata: Record<string, unknown> | undefined = storage.getMetadata(metadataTarget, propertyName);

			return {
				...(options.array === true && { isArray: true }),
				isPrimary: Boolean(options.primary),
				isSelected: options.select !== false,
				...(IsBigIntColumnType(options.type) && options.array !== true && options.unsigned !== true && mode !== "virtual-property" && { isSignedBigInt: true }),
				...(options.type === undefined && MANAGED_COLUMN_TYPES.has(mode) && { managedType: MANAGED_COLUMN_TYPES.get(mode) }),
				metadata,
				name: propertyName as keyof E,
				precision: options.precision,
				// eslint-disable-next-line @elsikora/typescript/no-non-null-assertion
				type: options.type!,
			};
		}),
		...relationList.map(({ propertyName, relationType, type }: TTypeOrmRelationMetadataArguments) => {
			const metadata: Record<string, unknown> | undefined = storage.getMetadata(metadataTarget, propertyName);

			let relationTarget: IApiBaseEntity | undefined;
			let resolvedRelationTarget: unknown = type;

			if (typeof type === "function") {
				try {
					resolvedRelationTarget = (type as () => unknown)();
				} catch {
					resolvedRelationTarget = type;
				}
			}

			if (typeof resolvedRelationTarget === "string") {
				relationTarget = { name: resolvedRelationTarget };
			} else if (typeof resolvedRelationTarget === "function" && resolvedRelationTarget.name) {
				relationTarget = resolvedRelationTarget;
			} else if (typeof resolvedRelationTarget === "object" && resolvedRelationTarget !== null && "name" in resolvedRelationTarget && typeof (resolvedRelationTarget as { name?: unknown }).name === "string") {
				relationTarget = resolvedRelationTarget;
			}

			return {
				isPrimary: false,
				metadata,
				name: propertyName as keyof E,
				relation: relationTarget
					? {
							target: relationTarget,
						}
					: undefined,
				type: relationType,
			};
		}),
	];

	const primaryKey: IApiEntityColumn<E> | undefined = entityColumns.find((column: IApiEntityColumn<E>): boolean => column.isPrimary);

	return {
		columns: entityColumns,
		name: entity.name,
		primaryKey,
		tableName,
	};
}
