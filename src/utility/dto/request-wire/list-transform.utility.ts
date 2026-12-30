import type { TransformFnParams } from "class-transformer";

import { DtoRequestWireTransform } from "@utility/dto/request-wire/transform.utility";

/**
 * Registers the request transform of a list property of any `@ApiProperty*` scalar type.
 * Text cannot tell a list of one from a lone value, so a query, a path, and a form or multipart body read a lone value, such as `?counts=7`, as a one-item list; `?counts=1,2` is the single item `1,2`.
 * A JSON body can, so there a lone value stays as sent and `IsArray` refuses it. See `DtoRequestWireTransform` for where each reading applies.
 * @param {(item: unknown) => unknown} [parseItem] - Converts one text item, and returns any other value as it is for the validators to reject. Without it items stay as sent.
 * @returns {PropertyDecorator} Decorator that registers the transform on the property.
 */
export function DtoRequestWireListTransform(parseItem: (item: unknown) => unknown = (item: unknown): unknown => item): PropertyDecorator {
	return DtoRequestWireTransform(
		({ value }: TransformFnParams): unknown => {
			if (value === undefined || value === null) {
				return value;
			}

			return (Array.isArray(value) ? (value as Array<unknown>) : [value]).map((item: unknown): unknown => parseItem(item));
		},
		({ value }: TransformFnParams): unknown => value,
	);
}
