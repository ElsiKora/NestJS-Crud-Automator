/**
 * Entities of one read and the database's own UTC text of its microsecond timestamptz order fields, from the same statement.
 * @template E The entity type
 */
export interface IApiFunctionKeyPageLoaderExactPage<E> {
	items: Array<E>;
	keyOf: (item: object) => string;
	values: ReadonlyMap<string, ReadonlyArray<string>>;
}
