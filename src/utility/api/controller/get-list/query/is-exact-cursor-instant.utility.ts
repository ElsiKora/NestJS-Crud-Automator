import type { TApiControllerGetListQueryCompiledOrderField } from "@type/class/api/controller/get-list/compiled/order-field.type";

import { API_CONTROLLER_CURSOR_MILLISECOND_TIMESTAMP_MAXIMUM_PRECISION } from "@constant/api-controller-cursor.constant";
import { EApiPropertyDateType, EApiPropertyDescribeType } from "@enum/decorator/api";

/**
 * Tells whether a CURSOR order field is a timestamptz whose values a JS Date cannot carry: a declared precision above 3, or none, which PostgreSQL stores as 6.
 * The cursor of such a field carries the database's own microsecond UTC text, read from the window statement, and seeks by it as a bound timestamptz.
 * @param {TApiControllerGetListQueryCompiledOrderField} field - Compiled order field.
 * @returns {boolean} Whether the field needs the exact microsecond path.
 */
export function ApiControllerGetListQueryIsExactCursorInstant(field: TApiControllerGetListQueryCompiledOrderField): boolean {
	if (field.type !== EApiPropertyDescribeType.DATE || !("format" in field.metadata) || field.metadata.format !== EApiPropertyDateType.DATE_TIME) {
		return false;
	}

	const precision: null | number | undefined = field.precision;

	return precision === undefined || precision === null || precision > API_CONTROLLER_CURSOR_MILLISECOND_TIMESTAMP_MAXIMUM_PRECISION;
}
