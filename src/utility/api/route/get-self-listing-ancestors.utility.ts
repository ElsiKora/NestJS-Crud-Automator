import type { Type } from "@nestjs/common";

import { GetRegisteredAutoDtoChildren } from "@utility/register-auto-dto-child.utility";

/**
 * Finds the parent classes of a DTO that hold an object property listing their own class, such as a condition group whose conditions hold other groups.
 * Such a class leaves itself out of its own extra models, so a subclass inherits a list without it and references a component that nothing registers when the subclass alone is a route's body or response type.
 * @param {unknown} dto - DTO class, or any other route type, which has no such parents.
 * @returns {Array<Type<unknown>>} The self-listing parent classes, nearest first.
 */
export function ApiRouteGetSelfListingAncestors(dto: unknown): Array<Type<unknown>> {
	const ancestors: Array<Type<unknown>> = [];

	if (typeof dto !== "function") {
		return ancestors;
	}

	let ancestor: unknown = Object.getPrototypeOf(dto);

	while (typeof ancestor === "function" && ancestor !== Function.prototype) {
		const ancestorClass: Type<unknown> = ancestor as Type<unknown>;

		if (GetRegisteredAutoDtoChildren(ancestorClass.prototype as object)?.has(ancestorClass)) {
			ancestors.push(ancestorClass);
		}

		ancestor = Object.getPrototypeOf(ancestorClass);
	}

	return ancestors;
}
