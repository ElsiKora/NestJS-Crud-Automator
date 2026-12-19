import type { ExecutionContext } from "@nestjs/common";
import type { IApiBaseEntity } from "../../../src/index";

import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { ApiController, ApiControllerSecurable, ApiService, ApiServiceBase, CamelCaseString, EApiAuthenticationType, EApiAuthorizationMode, EApiControllerGetListQueryPaginationMode, EApiControllerGetListQueryUnlistedFields, EApiControllerRelationReferenceShape, EApiControllerRequestTarget, EApiRouteType, EFilterOperation, EFilterOrderDirection } from "../../../src/index";

export const E2E_MS_KEY_USER: Record<string, unknown> = { id: "ms-key-user" };

/**
 * Authenticates every request as the one test user.
 */
@Injectable()
export class E2eMsKeyGuard {
	public canActivate(context: ExecutionContext): boolean {
		context.switchToHttp().getRequest<{ user?: unknown }>().user = E2E_MS_KEY_USER;

		return true;
	}
}

/**
 * Creates the service of a ledger entity.
 * @param {new () => object} entity - The ledger entity
 * @returns {new () => ApiServiceBase<IApiBaseEntity>} The service class
 */
export const createMsKeyService = (entity: new () => object): new () => ApiServiceBase<IApiBaseEntity> => {
	@Injectable()
	@ApiService({ entity: entity as new () => IApiBaseEntity })
	class E2eMsKeyService extends ApiServiceBase<IApiBaseEntity> {
		@InjectRepository(entity)
		public readonly repository!: Repository<IApiBaseEntity>;
	}

	Object.defineProperty(E2eMsKeyService, "name", { value: `${entity.name}Service` });

	return E2eMsKeyService;
};

/**
 * Creates a PAGE GET_LIST controller over a ledger, ordered by name, that filters by createdAt and by the account's id.
 * @param {object} options - Controller options
 * @param {new () => object} options.entity - The ledger entity
 * @param {Record<string, unknown>} [options.include] - The account include, if the route publishes the account
 * @param {string} [options.namespace] - IAM namespace, if the list is scoped by IAM
 * @param {string} options.path - Route path
 * @param {new () => ApiServiceBase<IApiBaseEntity>} options.service - Its service
 * @returns {new () => unknown} The controller class
 */
export const createMsKeyController = (options: { entity: new () => object; include?: Record<string, unknown>; namespace?: string; path: string; service: new () => ApiServiceBase<IApiBaseEntity> }): new () => unknown => {
	class E2eMsKeyController {
		@Inject(options.service)
		public readonly service!: ApiServiceBase<IApiBaseEntity>;
	}

	Object.defineProperty(E2eMsKeyController, "name", { value: `${CamelCaseString(options.path)}Controller` });

	const authorization = options.namespace
		? {
				defaultMode: EApiAuthorizationMode.IAM,
				policyNamespace: options.namespace,
				resourceDefinition: {
					entity: options.entity,
					fields: [
						{ isFilterable: true, path: "resource.id", queryPath: "id" },
						{ isFilterable: true, path: "resource.accountId", queryPath: "account.id" },
					],
					namespace: options.namespace,
					resourcePath: `${options.namespace}/{id}`,
					resourceType: options.namespace,
				},
			}
		: undefined;
	const security = options.namespace ? { security: { authentication: { guard: E2eMsKeyGuard, type: EApiAuthenticationType.USER } } } : {};
	const controller = ApiController({
		...(authorization ? { authorization } : {}),
		entity: options.entity,
		name: `E2eMsKey${CamelCaseString(options.path)}`,
		path: options.path,
		routes: {
			[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
			[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
			[EApiRouteType.GET]: { generation: { isEnabled: false } },
			[EApiRouteType.GET_LIST]: {
				...security,
				...(options.include ? { relations: { response: { load: { include: options.include }, reference: { key: "id", shape: EApiControllerRelationReferenceShape.OBJECT } } } } : {}),
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: { fields: { "account.id": { allowedOperations: [EFilterOperation.EQ], isEnabled: true }, createdAt: { allowedOperations: [EFilterOperation.BETWEEN], isEnabled: true } }, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						order: { defaultOrder: [{ direction: EFilterOrderDirection.ASC, field: "name" }], fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						pagination: { mode: EApiControllerGetListQueryPaginationMode.PAGE },
					},
				},
			},
			[EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } },
			[EApiRouteType.UPDATE]: { generation: { isEnabled: false } },
		},
	} as never)(E2eMsKeyController) as new () => unknown;

	if (options.namespace) {
		ApiControllerSecurable()(controller as never);
	}

	return controller;
};

/**
 * Creates a PAGE GET_LIST and a GET controller over a batch, both publishing its loaded ledger rows through the one-to-many include.
 * @param {object} options - Controller options
 * @param {new () => object} options.entity - The batch entity
 * @param {Record<string, unknown>} options.include - The entries include
 * @param {string} options.path - Route path
 * @param {new () => ApiServiceBase<IApiBaseEntity>} options.service - Its service
 * @returns {new () => unknown} The controller class
 */
export const createMsKeyBatchController = (options: { entity: new () => object; include: Record<string, unknown>; path: string; service: new () => ApiServiceBase<IApiBaseEntity> }): new () => unknown => {
	class E2eMsKeyBatchController {
		@Inject(options.service)
		public readonly service!: ApiServiceBase<IApiBaseEntity>;
	}

	Object.defineProperty(E2eMsKeyBatchController, "name", { value: `${CamelCaseString(options.path)}Controller` });

	// A reference to a ledger row sends its whole primary key, (id, createdAt).
	const relations = { response: { load: { include: options.include }, reference: { shape: EApiControllerRelationReferenceShape.OBJECT } } };

	return ApiController({
		entity: options.entity,
		name: `E2eMsKey${CamelCaseString(options.path)}`,
		path: options.path,
		routes: {
			[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
			[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
			[EApiRouteType.GET]: { relations },
			[EApiRouteType.GET_LIST]: {
				relations,
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: { fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						order: { defaultOrder: [{ direction: EFilterOrderDirection.ASC, field: "id" }], fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
						pagination: { mode: EApiControllerGetListQueryPaginationMode.PAGE },
					},
				},
			},
			[EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } },
			[EApiRouteType.UPDATE]: { generation: { isEnabled: false } },
		},
	} as never)(E2eMsKeyBatchController) as new () => unknown;
};
