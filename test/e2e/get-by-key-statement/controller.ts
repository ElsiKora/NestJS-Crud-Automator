import { ApiController, EApiRouteType } from "../../../src/index";

import { E2eKeyReadItemEntity } from "./entity";
import { E2eKeyReadItemService } from "./service";

const DISABLED = { generation: { isEnabled: false } } as const;

@ApiController<E2eKeyReadItemEntity>({
	entity: E2eKeyReadItemEntity,
	path: "key-read-items",
	routes: {
		[EApiRouteType.CREATE]: DISABLED,
		[EApiRouteType.DELETE]: DISABLED,
		[EApiRouteType.GET]: {},
		[EApiRouteType.GET_LIST]: DISABLED,
		[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
		[EApiRouteType.UPDATE]: DISABLED,
	},
})
export class E2eKeyReadItemController {
	public constructor(public readonly service: E2eKeyReadItemService) {}
}
