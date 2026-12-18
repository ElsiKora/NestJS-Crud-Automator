import type { EApiRouteType } from "@enum/decorator/api";
import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerGetListQueryPlan } from "@interface/class/api/controller/get-list/query";
import type { TApiControllerGetListQueryCompiledPlan } from "@type/class/api/controller/get-list/compiled/plan.type";
import type { TApiControllerPropertiesRoute } from "@type/decorator/api/controller";
import type { Repository } from "typeorm";

import { ApiControllerGetListCursorDataSourceContract } from "@class/api/controller/get-list/cursor/data-source-contract.class";
import { EApiControllerGetListQueryPaginationMode, EApiRouteType as EApiRouteTypeValue } from "@enum/decorator/api";
import { ApiControllerGetListQueryGetPaginationMode } from "@utility/api/controller/get-list/query/get-pagination-mode.utility";
import { ApiControllerGetListQueryPlanGet } from "@utility/api/controller/get-list/query/plan/get.utility";
import { ApiControllerGetMethodName } from "@utility/api/controller/get/method-name.utility";

/**
 * Validates the physical precision of each millisecond timestamptz order field of a CURSOR GET_LIST route against its table at bootstrap.
 * Only a query can read the physical column, so this runs after the synchronous storage contract; the route runs it again before query I/O.
 * @param {object} controllerPrototype - Prototype of the generated controller, which holds the compiled query plan
 * @param {Repository<E>} repository - Repository of the controller entity
 * @param {TApiControllerPropertiesRoute<E, EApiRouteType> | undefined} route - GET_LIST route configuration, absent for an unlisted generated route
 * @param {string} source - Route named in the error
 * @template E - The entity type
 * @returns {Promise<void>} Resolves when every millisecond field is millisecond storage
 * @throws {Error} When a millisecond timestamptz order field is stored with a finer physical precision
 */
export async function ApiControllerAssertRouteTimestampPrecision<E extends IApiBaseEntity>(controllerPrototype: object, repository: Repository<E>, route: TApiControllerPropertiesRoute<E, EApiRouteType> | undefined, source: string): Promise<void> {
	if (route?.generation?.isEnabled === false) {
		return;
	}

	const plan: IApiControllerGetListQueryPlan | undefined = ApiControllerGetListQueryPlanGet(controllerPrototype, ApiControllerGetMethodName(EApiRouteTypeValue.GET_LIST));

	// The synchronous storage contract already refused a CURSOR plan that is not compiled.
	if (!plan || ApiControllerGetListQueryGetPaginationMode(plan) !== EApiControllerGetListQueryPaginationMode.CURSOR || !("serverFields" in plan.order)) {
		return;
	}

	await ApiControllerGetListCursorDataSourceContract.assertRoutePhysicalPrecisionSafe(repository, plan as TApiControllerGetListQueryCompiledPlan, source);
}
