import { Inject } from "@nestjs/common";

import { ApiController, EApiControllerGetListQueryPaginationMode, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget, EApiRouteType, EFilterOrderDirection } from "../../../src/index";

import { E2eSqliteDatetimeEntryEntity } from "./entry.entity";
import { E2eSqliteDatetimeEntryService } from "./service";

@ApiController<E2eSqliteDatetimeEntryEntity>({
	entity: E2eSqliteDatetimeEntryEntity,
	name: "E2eSqliteDatetimeEntries",
	path: "sqlite-datetime-entries",
	routes: {
		[EApiRouteType.CREATE]: { generation: { isEnabled: false } },
		[EApiRouteType.DELETE]: { generation: { isEnabled: false } },
		[EApiRouteType.GET]: { generation: { isEnabled: false } },
		[EApiRouteType.GET_LIST]: {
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
})
export class E2eSqliteDatetimeEntryController {
	@Inject(E2eSqliteDatetimeEntryService)
	public readonly service!: E2eSqliteDatetimeEntryService;
}
