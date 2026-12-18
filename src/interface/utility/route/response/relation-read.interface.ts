import type { FindOneOptions } from "typeorm";

/**
 * Relation options of a read that a route answers with its `relations.response` config, as `ApiRouteResponseRelationRead` builds them.
 * @template E - Entity type of the read.
 */
export interface IApiRouteResponseRelationRead<E> {
	/**
	 * Find options to spread into the read: the relations to join or load, how to load them, and the relations whose reference TypeORM reads from the row's join columns through `loadRelationIds`.
	 */
	properties: Pick<FindOneOptions<E>, "loadRelationIds" | "relationLoadStrategy" | "relations">;
	/**
	 * Top-level relations whose reference the read takes from the row's join columns, without a join; empty when the read joins every included relation.
	 */
	referenceRelations: ReadonlyArray<string>;
}
