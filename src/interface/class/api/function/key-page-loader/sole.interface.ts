/**
 * Result of a read that must name at most one row, decided by one statement.
 * @template E The entity type
 */
export interface IApiFunctionKeyPageLoaderSole<E> {
	/** Whether the deciding statement found more than one row. */
	isAmbiguous: boolean;
	/** The one entity, or null when no row matched or several did. */
	item: E | null;
}
