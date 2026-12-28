import type { EntityMetadata, FindOptionsOrder } from "typeorm";

import { EFilterOrderDirection } from "@enum/filter";

/**
 * Ends the order of a PAGE list with the primary key columns it does not name, so rows with equal order values keep one place across pages and inside a page.
 * The key takes the direction of the last order entry, which lets one index on the order columns and the key serve the read in either direction. A list without an order keeps the `orderBy` of its entity, which TypeORM applies only while the read names no order, and otherwise sorts by the key alone.
 * @template E The entity type
 * @param {EntityMetadata} metadata - Metadata of the listed entity
 * @param {FindOptionsOrder<E> | undefined} order - Order the request and the route configuration give
 * @returns {FindOptionsOrder<E> | undefined} The order with the whole primary key in it, or undefined when neither an order nor a key exists
 */
export function ApiControllerGetListQueryCompleteOrder<E>(metadata: EntityMetadata, order: FindOptionsOrder<E> | undefined): FindOptionsOrder<E> | undefined {
	const completed: Record<string, unknown> = order && Object.keys(order).length > 0 ? { ...(order as Record<string, unknown>) } : readEntityOrder(metadata);
	const last: unknown = Object.values(completed).at(-1);
	const lastDirection: unknown = typeof last === "object" && last !== null ? (last as { direction?: unknown }).direction : last;
	const direction: EFilterOrderDirection = String(lastDirection).toUpperCase() === "DESC" ? EFilterOrderDirection.DESC : EFilterOrderDirection.ASC;

	for (const { propertyPath } of metadata.primaryColumns) {
		if (!(propertyPath in completed)) {
			completed[propertyPath] = direction;
		}
	}

	return Object.keys(completed).length > 0 ? (completed as FindOptionsOrder<E>) : undefined;
}

/**
 * Reads the `orderBy` of an entity in the form of a find order.
 * @param {EntityMetadata} metadata - Metadata of the listed entity
 * @returns {Record<string, unknown>} Order by property path, empty when the entity declares none
 */
function readEntityOrder(metadata: EntityMetadata): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(metadata.orderBy ?? {}).map(([propertyPath, value]: [string, "ASC" | "DESC" | { nulls?: "NULLS FIRST" | "NULLS LAST"; order: "ASC" | "DESC" }]): [string, unknown] => {
			if (typeof value === "string") {
				return [propertyPath, value];
			}

			return [propertyPath, { direction: value.order, ...(value.nulls ? { nulls: value.nulls === "NULLS FIRST" ? "FIRST" : "LAST" } : {}) }];
		}),
	);
}
