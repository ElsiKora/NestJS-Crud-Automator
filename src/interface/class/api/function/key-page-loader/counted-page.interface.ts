/**
 * Entities of one page and the total of a read that stops counting at a ceiling.
 * @template E The entity type
 */
export interface IApiFunctionKeyPageLoaderCountedPage<E> {
	/** Whether `totalCount` counts every matching entity; false when more than the ceiling match. */
	isTotalCountExact: boolean;
	items: Array<E>;
	/** Count of matching entities, at most the ceiling. */
	totalCount: number;
}
