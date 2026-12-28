export interface IApiGetListResponseResult<T> {
	count: number;
	currentPage: number;
	/** Whether `totalCount` counts every matching row. False when a generated PAGE route stopped at its ceiling of 10,000 rows, which `totalCount` then holds. */
	isTotalCountExact: boolean;
	items: Array<T>;
	totalCount: number;
	totalPages: number;
}
