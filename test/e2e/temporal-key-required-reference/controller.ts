import type { IApiBaseEntity } from "../../../src/index";

import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { ApiController, ApiService, ApiServiceBase, CamelCaseString, EApiControllerGetListQueryPaginationMode, EApiControllerGetListQueryUnlistedFields, EApiControllerRelationReferenceShape, EApiControllerRequestTarget, EApiRouteType, EFilterOperation, EFilterOrderDirection } from "../../../src/index";

/**
 * Creates the service of a ledger entity.
 * @param {new () => object} entity - The ledger entity
 * @returns {new () => ApiServiceBase<IApiBaseEntity>} The service class
 */
export const createRequiredReferenceService = (entity: new () => object): new () => ApiServiceBase<IApiBaseEntity> => {
	@Injectable()
	@ApiService({ entity: entity as new () => IApiBaseEntity })
	class E2eRequiredReferenceService extends ApiServiceBase<IApiBaseEntity> {
		@InjectRepository(entity)
		public readonly repository!: Repository<IApiBaseEntity>;
	}

	Object.defineProperty(E2eRequiredReferenceService, "name", { value: `${entity.name}Service` });

	return E2eRequiredReferenceService;
};

/**
 * Creates a PAGE GET_LIST controller over a ledger, ordered by name, that publishes one required reference by its id and filters by createdAt.
 * @param {object} options - Controller options
 * @param {new () => object} options.entity - The ledger entity
 * @param {string} options.path - Route path
 * @param {string} options.relation - The reference the route includes
 * @param {new () => ApiServiceBase<IApiBaseEntity>} options.service - Its service
 * @returns {new () => unknown} The controller class
 */
export const createRequiredReferenceController = (options: { entity: new () => object; path: string; relation: string; service: new () => ApiServiceBase<IApiBaseEntity> }): new () => unknown => {
	class E2eRequiredReferenceController {
		@Inject(options.service)
		public readonly service!: ApiServiceBase<IApiBaseEntity>;
	}

	Object.defineProperty(E2eRequiredReferenceController, "name", { value: `${CamelCaseString(options.path)}Controller` });

	return ApiController({
		entity: options.entity,
		name: `E2eRequiredReference${CamelCaseString(options.path)}`,
		path: options.path,
		routes: {
			[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
			[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
			[EApiRouteType.GET]: { generation: { isEnabled: false } },
			[EApiRouteType.GET_LIST]: {
				relations: { response: { load: { include: { [options.relation]: true } }, reference: { key: "id", shape: EApiControllerRelationReferenceShape.OBJECT } } },
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: { fields: { createdAt: { allowedOperations: [EFilterOperation.BETWEEN], isEnabled: true } }, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						order: { defaultOrder: [{ direction: EFilterOrderDirection.ASC, field: "name" }], fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						pagination: { mode: EApiControllerGetListQueryPaginationMode.PAGE },
					},
				},
			},
			[EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } },
			[EApiRouteType.UPDATE]: { generation: { isEnabled: false } },
		},
	} as never)(E2eRequiredReferenceController) as new () => unknown;
};
