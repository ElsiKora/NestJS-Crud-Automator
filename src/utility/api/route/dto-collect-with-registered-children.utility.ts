import type { Type } from "@nestjs/common";

import { ApiRouteGetSelfListingAncestors } from "@utility/api/route/get-self-listing-ancestors.utility";
import { GetRegisteredAutoDtoChildrenRecursive } from "@utility/register-auto-dto-child.utility";

/**
 * Adds a DTO, all registered nested manual DTO children, and the parent classes that list their own class of the DTO and of every class it reaches (see `ApiRouteGetSelfListingAncestors`) to an accumulator.
 * @param {Array<Type<unknown>>} target - DTO accumulator.
 * @param {Array<Type<unknown>> | Type<unknown>} dto - DTO or DTO list to add.
 * @returns {void}
 */
export function ApiRouteCollectDtoWithRegisteredChildren(target: Array<Type<unknown>>, dto: Array<Type<unknown>> | Type<unknown>): void {
	if (Array.isArray(dto)) {
		for (const item of dto) {
			ApiRouteCollectDtoWithRegisteredChildren(target, item);
		}

		return;
	}

	if (!target.includes(dto)) {
		target.push(dto);
	}

	for (const child of [...GetRegisteredAutoDtoChildrenRecursive(dto.prototype as object), ...ApiRouteGetSelfListingAncestors(dto)]) {
		if (!target.includes(child)) {
			target.push(child);
		}
	}
}
