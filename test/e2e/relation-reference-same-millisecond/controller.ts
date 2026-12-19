import type { IApiBaseEntity } from "../../../src/index";

import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { ApiController, ApiService, ApiServiceBase, CamelCaseString, EApiControllerGetListQueryPaginationMode, EApiControllerGetListQueryUnlistedFields, EApiControllerRelationReferenceShape, EApiControllerRequestTarget, EApiRouteType, EFilterOrderDirection } from "../../../src/index";

/**
 * Creates the service of the ledger entity.
 * @param {new () => object} entity - The ledger entity
 * @returns {new () => ApiServiceBase<IApiBaseEntity>} The service class
 */
export const createReferenceMsService = (entity: new () => object): new () => ApiServiceBase<IApiBaseEntity> => {
	@Injectable()
	@ApiService({ entity: entity as new () => IApiBaseEntity })
	class E2eReferenceMsEntryService extends ApiServiceBase<IApiBaseEntity> {
		@InjectRepository(entity)
		public readonly repository!: Repository<IApiBaseEntity>;
	}

	return E2eReferenceMsEntryService;
};

/**
 * Creates a PAGE GET_LIST controller that publishes the owner of each entry as a reference.
 * @param {new () => object} entity - The ledger entity
 * @param {new () => ApiServiceBase<IApiBaseEntity>} service - Its service
 * @param {string} path - Route path
 * @param {Record<string, unknown>} include - The owner include
 * @returns {new () => unknown} The controller class
 */
export const createReferenceMsController = (entity: new () => object, service: new () => ApiServiceBase<IApiBaseEntity>, path: string, include: Record<string, unknown>): new () => unknown => {
	class E2eReferenceMsController {
		@Inject(service)
		public readonly service!: ApiServiceBase<IApiBaseEntity>;
	}

	Object.defineProperty(E2eReferenceMsController, "name", { value: `${CamelCaseString(path)}Controller` });

	return ApiController({
		entity,
		name: `E2eReferenceMs${CamelCaseString(path)}`,
		path,
		routes: {
			[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
			[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
			[EApiRouteType.GET]: { generation: { isEnabled: false } },
			[EApiRouteType.GET_LIST]: {
				relations: { response: { load: { include }, reference: { key: "id", shape: EApiControllerRelationReferenceShape.OBJECT } } },
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: { fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						order: { defaultOrder: [{ direction: EFilterOrderDirection.ASC, field: "name" }], fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						pagination: { mode: EApiControllerGetListQueryPaginationMode.PAGE },
					},
				},
			},
			[EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } },
			[EApiRouteType.UPDATE]: { generation: { isEnabled: false } },
		},
	} as never)(E2eReferenceMsController) as new () => unknown;
};
