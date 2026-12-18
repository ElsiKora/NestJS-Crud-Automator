import type { EApiRouteType } from "@enum/decorator/api";
import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerPathPlan } from "@interface/class/api/controller/path";
import type { IApiControllerPropertiesRouteBaseRelationsResponseLoad } from "@interface/decorator/api/controller/properties/route/base/relations/response/load.interface";
import type { TApiControllerPropertiesRoute } from "@type/decorator/api/controller";
import type { Repository } from "typeorm";

import { ApiFunctionKeyPageLoader } from "@class/api/function/key-page-loader.class";

/**
 * Fails startup when the generated GET reads a row by the millisecond its path names and loads a relation on a driver that reads the row back by the key a JavaScript `Date` holds.
 * The GET loads the eager relations of the entity and the relations of its response load; a relation that a scope condition joins is refused when the request reads.
 * @param {Repository<E>} repository - Repository of the controller entity
 * @param {IApiControllerPathPlan | undefined} pathPlan - Compiled path plan of the GET, absent when the factory compiled none
 * @param {TApiControllerPropertiesRoute<E, EApiRouteType.GET> | undefined} route - GET route configuration, absent for an unlisted generated route
 * @param {string} source - Route named in the error
 * @template E - The entity type
 * @throws {Error} When the GET would load a relation over a millisecond row path on such a driver
 */
export function ApiControllerAssertRouteRangeRead<E extends IApiBaseEntity>(repository: Repository<E>, pathPlan: IApiControllerPathPlan | undefined, route: TApiControllerPropertiesRoute<E, EApiRouteType.GET> | undefined, source: string): void {
	if (route?.generation?.isEnabled === false || !pathPlan || pathPlan.rangeFields.length === 0) {
		return;
	}

	const responseLoad: IApiControllerPropertiesRouteBaseRelationsResponseLoad<E> | undefined = route?.relations?.response?.load;
	const rangeFieldNames: string = pathPlan.rangeFields.map((field: string): string => JSON.stringify(field)).join(", ");

	ApiFunctionKeyPageLoader.assertSoleRead(repository, { relationLoadStrategy: responseLoad?.relationLoadStrategy, relations: responseLoad?.include }, `${source}, binding ${rangeFieldNames} in its path,`);
}
