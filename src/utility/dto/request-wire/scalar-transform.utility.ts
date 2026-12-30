import type { TransformFnParams } from "class-transformer";

import { DtoRequestWireListTransform } from "@utility/dto/request-wire/list-transform.utility";
import { DtoRequestWireTransform } from "@utility/dto/request-wire/transform.utility";

/**
 * Registers the request transform of an `ApiPropertyNumber` or `ApiPropertyBoolean` property, which converts canonical text only where the request carries the value as text.
 * A JSON body keeps the value as sent, so it must send a JSON number or boolean and `"5"` fails the validator. See `DtoRequestWireTransform` for where each reading applies and `DtoRequestWireListTransform` for lists.
 * A list sent for a single value, such as `{ n: ["007"] }` or `?n=1&n=2`, stays a list for the validator to reject.
 * @param {(item: unknown) => unknown} parseItem - Converts one text item, and returns any other value as it is for the validators to reject.
 * @param {boolean} isArray - Whether the property is a list.
 * @returns {PropertyDecorator} Decorator that registers the transform on the property.
 */
export function DtoRequestWireScalarTransform(parseItem: (item: unknown) => unknown, isArray: boolean): PropertyDecorator {
	if (isArray) {
		return DtoRequestWireListTransform(parseItem);
	}

	return DtoRequestWireTransform(
		({ value }: TransformFnParams): unknown => (value === undefined || value === null || Array.isArray(value) ? value : parseItem(value)),
		({ value }: TransformFnParams): unknown => value,
	);
}
