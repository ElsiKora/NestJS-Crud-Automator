import type { ObjectLiteral, SelectQueryBuilder } from "typeorm";

/**
 * Keys of one page, read as database text, and the builder that loads their entities.
 * @template E The entity type
 */
export interface IApiFunctionKeyPageLoaderKeyPage<E extends ObjectLiteral> {
	/** Builder of the entities of the page in page order, or undefined when the page is empty. */
	builder: SelectQueryBuilder<E> | undefined;
	/** Count of distinct keys the page statement returned. */
	keyCount: number;
}
