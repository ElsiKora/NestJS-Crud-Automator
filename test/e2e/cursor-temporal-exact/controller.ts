import type { ApiServiceBase, IApiBaseEntity } from "../../../src/index";

import { Inject } from "@nestjs/common";

import { ApiController, CamelCaseString, EApiControllerGetListQueryPaginationMode, EApiControllerGetListQueryUnlistedFields, EApiControllerRelationReferenceShape, EApiControllerRequestTarget, EApiRouteType, EFilterOperation, EFilterOrderDirection } from "../../../src/index";

type TExactCursorOrderEntry = { direction: EFilterOrderDirection; field: string };

type TExactCursorControllerOptions = {
	defaultOrder?: ReadonlyArray<TExactCursorOrderEntry>;
	entity: new () => IApiBaseEntity;
	include?: Record<string, boolean>;
	isCreatedAtFilterEnabled?: boolean;
	path: string;
	service: new (...arguments_: Array<never>) => unknown;
	tieBreakers: ReadonlyArray<TExactCursorOrderEntry>;
};

/**
 * Creates a generated CURSOR GET_LIST controller over a timestamptz order.
 * @param {TExactCursorControllerOptions} options - Route variant
 * @returns {new () => unknown} The controller class
 */
export const createExactCursorController = (options: TExactCursorControllerOptions): new () => unknown => {
	class E2eCursorExactController {
		@Inject(options.service)
		public readonly service!: ApiServiceBase<IApiBaseEntity>;
	}

	// Every controller of one application needs its own class name, because the name starts its generated DTO names.
	Object.defineProperty(E2eCursorExactController, "name", { value: `${CamelCaseString(options.path)}Controller` });

	return ApiController({
		entity: options.entity,
		name: `E2eCursorExact${CamelCaseString(options.path)}`,
		path: options.path,
		routes: {
			[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
			[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
			[EApiRouteType.GET]: { generation: { isEnabled: false } },
			[EApiRouteType.GET_LIST]: {
				...(options.include ? { relations: { response: { load: { include: options.include }, reference: { key: "id", shape: EApiControllerRelationReferenceShape.OBJECT } } } } : {}),
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: {
							fields: options.isCreatedAtFilterEnabled ? { createdAt: { allowedOperations: [EFilterOperation.GTE, EFilterOperation.LT, EFilterOperation.BETWEEN], isEnabled: true } } : {},
							unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
						},
						order: {
							...(options.defaultOrder ? { defaultOrder: options.defaultOrder } : {}),
							fields: {},
							tieBreakers: options.tieBreakers,
							unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
						},
						pagination: { mode: EApiControllerGetListQueryPaginationMode.CURSOR },
					},
				},
			},
			[EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } },
			[EApiRouteType.UPDATE]: { generation: { isEnabled: false } },
		},
	} as never)(E2eCursorExactController) as new () => unknown;
};
