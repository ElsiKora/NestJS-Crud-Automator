import { Body, Controller, HttpCode, HttpStatus, Post, RequestMethod } from "@nestjs/common";
import { DataSource, type Repository } from "typeorm";

import { ApiController, ApiRouteCustom, ApiService, ApiServiceBase, EApiDtoType, EApiRouteType } from "../../../src/index";

import { E2eRecursionConditionDTO, E2eRecursionGroupDTO, E2eRecursionNodeDTO, E2eRecursionSubGroupDTO } from "./dto";
import { E2eRecursionRuleEntity } from "./entity";

const DISABLED = { generation: { isEnabled: false } } as const;

// Only this controller goes into its own document, so nothing else registers the parent of the subclass.
@ApiController<E2eRecursionRuleEntity>({ entity: E2eRecursionRuleEntity, path: "recursion-sub", routes: { [EApiRouteType.CREATE]: DISABLED, [EApiRouteType.DELETE]: DISABLED, [EApiRouteType.GET]: DISABLED, [EApiRouteType.GET_LIST]: DISABLED, [EApiRouteType.PARTIAL_UPDATE]: DISABLED, [EApiRouteType.UPDATE]: DISABLED } })
export class E2eRecursionSubController {
	public service!: never;

	@ApiRouteCustom<E2eRecursionRuleEntity>({ dto: { [EApiDtoType.BODY]: E2eRecursionSubGroupDTO }, resource: { action: "recursion.subBody", entity: E2eRecursionRuleEntity }, response: { status: HttpStatus.OK, type: E2eRecursionConditionDTO }, route: { method: RequestMethod.POST, path: "body", type: EApiRouteType.CREATE } })
	public body(): void {}

	@ApiRouteCustom<E2eRecursionRuleEntity>({ resource: { action: "recursion.subResponse", entity: E2eRecursionRuleEntity }, response: { status: HttpStatus.OK, type: E2eRecursionSubGroupDTO }, route: { method: RequestMethod.GET, path: "response", type: EApiRouteType.GET } })
	public response(): void {}
}

@Controller("recursion-echo")
export class E2eRecursionEchoController {
	/**
	 * Answers how deep a validated condition group nests.
	 * @param {E2eRecursionGroupDTO} body - Condition group.
	 * @returns {{ depth: number }} Depth of the deepest group, the outer group counting as 1.
	 */
	@HttpCode(HttpStatus.OK)
	@Post()
	public echo(@Body() body: E2eRecursionGroupDTO): { depth: number } {
		const measure = (group: E2eRecursionGroupDTO): number => 1 + Math.max(0, ...group.conditions.filter((condition: unknown): condition is E2eRecursionGroupDTO => condition instanceof E2eRecursionGroupDTO).map(measure));

		return { depth: measure(body) };
	}
}

@ApiController<E2eRecursionRuleEntity>({ entity: E2eRecursionRuleEntity, path: "recursion", routes: { [EApiRouteType.CREATE]: DISABLED, [EApiRouteType.DELETE]: DISABLED, [EApiRouteType.GET]: DISABLED, [EApiRouteType.GET_LIST]: DISABLED, [EApiRouteType.PARTIAL_UPDATE]: DISABLED, [EApiRouteType.UPDATE]: DISABLED } })
export class E2eRecursionController {
	public service!: never;

	@ApiRouteCustom<E2eRecursionRuleEntity>({ resource: { action: "recursion.group", entity: E2eRecursionRuleEntity }, response: { status: HttpStatus.OK, type: E2eRecursionGroupDTO }, route: { method: RequestMethod.GET, path: "group", type: EApiRouteType.GET } })
	public group(): void {}

	@ApiRouteCustom<E2eRecursionRuleEntity>({ resource: { action: "recursion.node", entity: E2eRecursionRuleEntity }, response: { status: HttpStatus.OK, type: E2eRecursionNodeDTO }, route: { method: RequestMethod.GET, path: "node", type: EApiRouteType.GET } })
	public node(): void {}
}

const RECURSION_DATA_SOURCE: DataSource = new DataSource({ entities: [E2eRecursionRuleEntity], type: "postgres" });

// Metadata is enough for the repository check at bootstrap; the test never connects.
await (RECURSION_DATA_SOURCE as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();

@ApiService<E2eRecursionRuleEntity>({ entity: E2eRecursionRuleEntity })
class E2eRecursionRuleService extends ApiServiceBase<E2eRecursionRuleEntity> {
	public readonly repository: Repository<E2eRecursionRuleEntity> = RECURSION_DATA_SOURCE.getRepository(E2eRecursionRuleEntity);
}

@ApiController<E2eRecursionRuleEntity>({ entity: E2eRecursionRuleEntity, path: "recursion-rules", routes: { [EApiRouteType.CREATE]: {}, [EApiRouteType.DELETE]: DISABLED, [EApiRouteType.GET]: {}, [EApiRouteType.GET_LIST]: DISABLED, [EApiRouteType.PARTIAL_UPDATE]: DISABLED, [EApiRouteType.UPDATE]: DISABLED } })
export class E2eRecursionRuleController {
	public service: E2eRecursionRuleService = new E2eRecursionRuleService();
}
