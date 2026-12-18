/**
 * Sets each relation a read published from the row's join columns to `null` when one of those columns is null.
 * TypeORM `loadRelationIds` keeps the referenced columns of a null join column as an object of nulls, such as `{ id: null }`,
 * while a join finds no related row for it, so the relation reads `null` as it would after a join.
 * @template T - Read result type.
 * @param {T} result - An entity or an array of entities, changed in place; any other value is returned unchanged.
 * @param {ReadonlyArray<string>} referenceRelations - Relations the read published from join columns.
 * @returns {T} The result.
 */
export function ApiRouteResponseNullRelationReferences<T>(result: T, referenceRelations: ReadonlyArray<string>): T {
	if (referenceRelations.length === 0 || result === null || typeof result !== "object") {
		return result;
	}

	const entities: Array<unknown> = Array.isArray(result) ? result : [result];

	for (const entity of entities) {
		if (entity === null || typeof entity !== "object") {
			continue;
		}

		const record: Record<string, unknown> = entity as Record<string, unknown>;

		for (const relationName of referenceRelations) {
			const reference: unknown = record[relationName];

			if (reference !== null && typeof reference === "object" && Object.values(reference).some((value: unknown): boolean => value === null || value === undefined)) {
				record[relationName] = null;
			}
		}
	}

	return result;
}
