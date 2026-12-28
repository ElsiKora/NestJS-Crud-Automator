import type { TApiFunctionGetListProperties } from "@type/decorator/api/function";
import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { EntityMetadata, ObjectLiteral, Repository } from "typeorm";

import { EFilterOrderDirection } from "@enum/filter";
import { DatabaseTypeOrmIsRepository } from "@utility/database/typeorm/is/repository.utility";

/**
 * Ends the order of a generated PAGE list with the primary key columns it does not name, so rows with equal order values keep one place across pages and inside a page.
 * The key takes the direction of the last order entry, which lets one index on the order columns and the key serve the read in either direction. A list without an order keeps the `orderBy` of its entity, which TypeORM applies only while the read names no order, and otherwise sorts by the key alone.
 * The options stay as they are when an entity `orderBy` names something else than columns, and for a joined read on SQL Server: TypeORM ends the key statement of such a read with the key itself, and SQL Server refuses a column listed twice.
 * @template E The entity type
 * @param {Repository<E>} repository - Repository of the list
 * @param {TApiFunctionGetListProperties<E>} properties - Find options of the list, as the BEFORE subscribers leave them
 * @param {boolean} isJoined - Whether the read may join a relation
 * @returns {TApiFunctionGetListProperties<E>} The options themselves when nothing is to add, otherwise a copy with the completed order
 */
export function ApiControllerGetListQueryCompleteOrder<E extends ObjectLiteral>(repository: Repository<E>, properties: TApiFunctionGetListProperties<E>, isJoined: boolean): TApiFunctionGetListProperties<E> {
	if (!DatabaseTypeOrmIsRepository<E>(repository) || (isJoined && repository.manager.dataSource.options.type === "mssql")) {
		return properties;
	}

	const { metadata }: { metadata: EntityMetadata } = repository;
	const requested: ReadonlyArray<[string, unknown]> = Object.entries(properties.order ?? {}).filter(([, value]: [string, unknown]): boolean => value !== undefined);
	const entries: ReadonlyArray<[string, unknown]> | undefined = requested.length > 0 ? requested : readEntityOrder(metadata);

	if (!entries) {
		return properties;
	}

	const order: Record<string, unknown> = Object.fromEntries(entries);
	const direction: EFilterOrderDirection = readLastDirection(entries.at(-1)?.[1]);
	const isLoadedByQuery: boolean = (properties.relationLoadStrategy ?? repository.manager.dataSource.options.relationLoadStrategy) === "query";
	// TypeORM hands the order of a property that is a relation too on to the query that loads the relation, which reads it as an order of the related entity.
	const missing: ReadonlyArray<TTypeOrmColumnMetadata> = metadata.primaryColumns.filter(({ propertyPath }: TTypeOrmColumnMetadata): boolean => !isNamed(order, propertyPath) && !(isLoadedByQuery && metadata.findRelationWithPropertyPath(propertyPath) !== undefined));

	if (missing.length === 0) {
		return properties;
	}

	for (const { propertyPath } of missing) {
		order[propertyPath] = direction;
	}

	return Object.create(Object.getPrototypeOf(properties) as null | object, {
		...Object.getOwnPropertyDescriptors(properties),
		// eslint-disable-next-line @elsikora/typescript/naming-convention
		order: { configurable: true, enumerable: true, value: order, writable: true },
	}) as TApiFunctionGetListProperties<E>;
}

/**
 * Tells whether an order names a column, by its property path as one key or as nested objects.
 * @param {Record<string, unknown>} order - Find order
 * @param {string} propertyPath - Property path of the column
 * @returns {boolean} Whether the order holds the column
 */
function isNamed(order: Record<string, unknown>, propertyPath: string): boolean {
	let level: unknown = order;

	for (const segment of propertyPath.split(".")) {
		level = typeof level === "object" && level !== null ? (level as Record<string, unknown>)[segment] : undefined;
	}

	return order[propertyPath] !== undefined || level !== undefined;
}

/**
 * Reads the `orderBy` of an entity as find order entries. TypeORM also takes a relation or a database column name there, which a find order does not.
 * @param {EntityMetadata} metadata - Metadata of the listed entity
 * @returns {ReadonlyArray<[string, unknown]> | undefined} Order entries by property path, empty when the entity declares none, undefined when one names no column
 */
function readEntityOrder(metadata: EntityMetadata): ReadonlyArray<[string, unknown]> | undefined {
	const entries: Array<[string, unknown]> = [];

	for (const [name, value] of Object.entries(metadata.orderBy ?? {}) as Array<[string, "ASC" | "DESC" | { nulls?: "NULLS FIRST" | "NULLS LAST"; order: "ASC" | "DESC" }]>) {
		const column: TTypeOrmColumnMetadata | undefined = metadata.findColumnWithPropertyPathStrict(name) ?? metadata.findColumnWithDatabaseName(name);

		if (!column) {
			return undefined;
		}

		entries.push([column.propertyPath, typeof value === "string" ? value : { direction: value.order, ...(value.nulls ? { nulls: value.nulls === "NULLS FIRST" ? "FIRST" : "LAST" } : {}) }]);
	}

	return entries;
}

/**
 * Reads the direction of the last column of an order entry, the way TypeORM reads it.
 * @param {unknown} value - Direction, direction with nulls, or the order of an embedded object or a relation
 * @returns {EFilterOrderDirection} Direction, ascending unless the entry says otherwise
 */
function readLastDirection(value: unknown): EFilterOrderDirection {
	if (typeof value === "object" && value !== null) {
		return readLastDirection("direction" in value ? value.direction : Object.values(value).at(-1));
	}

	return value === "DESC" || value === "desc" || value === -1 ? EFilterOrderDirection.DESC : EFilterOrderDirection.ASC;
}
