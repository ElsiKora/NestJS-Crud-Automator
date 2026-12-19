import type { IApiControllerPropertiesRouteBaseRelationsResponse } from "@interface/decorator/api";
import type { IApiRouteResponseRelationRead } from "@interface/utility/route/response";
import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { FindOptionsRelations, RelationMetadata } from "typeorm";

import { ApiRouteResponseReferenceKeys } from "@utility/api/route/response/reference-keys.utility";
import { DatabaseTypeOrmIsRepository } from "@utility/database/typeorm/is/repository.utility";
import { DatabaseTypeOrmIsSubMillisecondKey } from "@utility/database/typeorm/is/sub-millisecond-key.utility";

/**
 * Builds the relation options of a read whose result a route answers with its `relations.response` config.
 * A top-level `include` entry set to `true` that names an owning, non-eager many-to-one or one-to-one relation is published
 * only as its reference. Its target must have no soft-delete column and no single-table-inheritance discriminator, since a join leaves a soft-deleted row, or a row of another subtype, out and the reference must stay null for it. When its join columns reference every column the reference publishes (the target's primary key, or the one `reference.key` names), the row's own join column values
 * already hold the reference, so the read takes it from them through TypeORM `loadRelationIds`, without a join. The value
 * is then an object of the referenced columns, such as `{ id }` or `{ id, createdAt }`, which names a row even when no
 * related row exists. TypeORM maps such ids back to the rows by their primary key as it hydrates it, a JavaScript `Date` for a date-time column, so an entity whose primary key
 * has a column that may store below the millisecond (`DatabaseTypeOrmIsSubMillisecondKey`) loads every relation through the join instead: two rows of one id
 * in one millisecond would otherwise share one reference. That depends only on the entity metadata. Every other relation, every relation of a route without a `reference`, and every relation of a repository whose metadata is unavailable, is loaded as `include` says.
 * @template E - Entity type of the read.
 * @param {unknown} repository - Repository of the service that reads, as the service exposes it.
 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined} responseRelations - Response relation config of the route.
 * @returns {IApiRouteResponseRelationRead<E>} Find options of the read, and the relations it publishes from join columns.
 */
export function ApiRouteResponseRelationRead<E>(repository: unknown, responseRelations: IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined): IApiRouteResponseRelationRead<E> {
	const include: FindOptionsRelations<E> | undefined = responseRelations?.load?.include;
	const relationLoadStrategy: IApiRouteResponseRelationRead<E>["properties"]["relationLoadStrategy"] = responseRelations?.load?.relationLoadStrategy;
	const unchanged: IApiRouteResponseRelationRead<E> = { properties: { relationLoadStrategy, relations: include }, referenceRelations: [] };

	// A route with no reference, such as a custom route that only loads, publishes no relation as a reference.
	const reference: IApiControllerPropertiesRouteBaseRelationsResponse<E>["reference"] | undefined = responseRelations?.reference;

	if (!include || !reference || !DatabaseTypeOrmIsRepository(repository) || !repository.manager.dataSource.isInitialized || repository.metadata.primaryColumns.some((column: TTypeOrmColumnMetadata): boolean => DatabaseTypeOrmIsSubMillisecondKey(repository.manager.dataSource.driver, column))) {
		return unchanged;
	}

	const loadedRelations: Record<string, unknown> = {};
	const referenceRelations: Array<string> = [];

	for (const [name, value] of Object.entries(include as Record<string, unknown>)) {
		const relation: RelationMetadata | undefined = repository.metadata.relations.find((candidate: RelationMetadata): boolean => candidate.propertyPath === name);

		if (value === true && relation && isJoinColumnReference(relation, reference.key)) {
			referenceRelations.push(name);

			continue;
		}

		loadedRelations[name] = value;
	}

	if (referenceRelations.length === 0) {
		return unchanged;
	}

	return {
		properties: {
			// eslint-disable-next-line @elsikora/typescript/naming-convention -- TypeORM names this find option.
			loadRelationIds: { disableMixedMap: true, relations: referenceRelations },
			relationLoadStrategy,
			relations: loadedRelations as FindOptionsRelations<E>,
		},
		referenceRelations: Object.freeze(referenceRelations),
	};
}

/**
 * Tells whether the row's join columns hold a relation's reference: the relation owns its join columns, points at one row,
 * is loaded only when asked, its target can be neither soft-deleted nor a subtype of a single-table hierarchy, and its join columns reference every column the reference publishes.
 * @param {RelationMetadata} relation - The relation.
 * @param {string} [referenceKey] - Configured `reference.key`.
 * @returns {boolean} Whether the reference can be read from the row alone.
 */
function isJoinColumnReference(relation: RelationMetadata, referenceKey?: string): boolean {
	if (!(relation.isManyToOne || relation.isOneToOneOwner) || relation.isEager || relation.isLazy || relation.joinColumns.length === 0 || relation.inverseEntityMetadata.deleteDateColumn !== undefined || relation.inverseEntityMetadata.discriminatorColumn !== undefined) {
		return false;
	}

	const referenceKeys: ReadonlyArray<string> = ApiRouteResponseReferenceKeys(
		relation.inverseEntityMetadata.primaryColumns.map((column: TTypeOrmColumnMetadata): string => column.propertyPath),
		referenceKey,
	);

	return referenceKeys.every((key: string): boolean => relation.joinColumns.some((column: TTypeOrmColumnMetadata): boolean => column.referencedColumn?.propertyPath === key && column.referencedColumn.relationMetadata === undefined));
}
