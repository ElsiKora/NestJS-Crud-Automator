import { ApiController, EApiRouteType } from "../../../src/index";

import { E2ePageOrderItemEntity, E2ePageOrderSortedEntity } from "./entity";
import { E2ePageOrderItemService, E2ePageOrderSortedService } from "./service";

const DISABLED = { generation: { isEnabled: false } } as const;
const ROUTES = { [EApiRouteType.CREATE]: DISABLED, [EApiRouteType.DELETE]: DISABLED, [EApiRouteType.GET]: DISABLED, [EApiRouteType.GET_LIST]: {}, [EApiRouteType.PARTIAL_UPDATE]: DISABLED, [EApiRouteType.UPDATE]: DISABLED } as const;

@ApiController<E2ePageOrderItemEntity>({ entity: E2ePageOrderItemEntity, path: "page-order-items", routes: ROUTES })
export class E2ePageOrderItemController {
	public constructor(public readonly service: E2ePageOrderItemService) {}
}

@ApiController<E2ePageOrderSortedEntity>({ entity: E2ePageOrderSortedEntity, path: "page-order-sorted", routes: ROUTES })
export class E2ePageOrderSortedController {
	public constructor(public readonly service: E2ePageOrderSortedService) {}
}
