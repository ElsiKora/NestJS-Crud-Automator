/**
 * Entities of one read and the database's own UTC text of its microsecond timestamptz order fields, from the same statement.
 * `values` holds the text of each entity of `items` at the same index.
 * @template E The entity type
 */
export interface IApiFunctionKeyPageLoaderExactPage<E> {
	items: Array<E>;
	values: ReadonlyArray<ReadonlyArray<string>>;
}
