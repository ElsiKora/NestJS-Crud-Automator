# Crud Automator Examples

## Semantic Timestamp Ownership

```ts
@ApiPropertyDescribe({
	type: EApiPropertyDescribeType.DATE,
	identifier: EApiPropertyDateIdentifier.CREATED_AT,
	format: EApiPropertyDateType.DATE_TIME,
})
insertedOn!: Date; // response-visible, omitted from generated write bodies

@ApiPropertyDescribe({
	type: EApiPropertyDescribeType.DATE,
	identifier: EApiPropertyDateIdentifier.DATE,
	format: EApiPropertyDateType.DATE_TIME,
})
createdAt!: Date; // writable business date despite the property name
```

## Standard CRUD

```ts
@Injectable()
@ApiService({ entity: UserEntity })
@ApiServiceObservable()
export class UserService extends ApiServiceBase<UserEntity> {
	constructor(@InjectRepository(UserEntity) public readonly repository: Repository<UserEntity>) {
		super();
	}
}

@ApiController<UserEntity>({
	entity: UserEntity,
	path: "users",
	routes: {},
})
@ApiControllerObservable()
export class UserController {
	constructor(public service: UserService) {}
}
```

## GET_LIST Item DTO

```ts
class PublicUserResponseDto {
	@Expose()
	id!: string;

	@Expose()
	email!: string;
}

@ApiController<UserEntity>({
	entity: UserEntity,
	routes: {
		[EApiRouteType.GET_LIST]: {
			dto: {
				[EApiDtoType.RESPONSE]: {
					itemType: PublicUserResponseDto,
					name: "PublicUserListResponseDto",
				},
			},
		},
	},
})
export class UserController {
	constructor(public service: UserService) {}
}
```

## Typed GET_LIST Query Plan

```ts
@ApiController<UserEntity>({
	entity: UserEntity,
	routes: {
		[EApiRouteType.GET_LIST]: {
			dto: {
				[EApiDtoType.RESPONSE]: {
					itemType: PublicUserResponseDto,
				},
			},
			request: {
				[EApiControllerRequestTarget.QUERY]: {
					filter: {
						fields: {
							email: { isEnabled: false },
							status: {
								allowedOperations: [EFilterOperation.EQ],
								isEnabled: true,
								missingBehavior: EApiControllerGetListQueryFilterMissingBehavior.REJECT,
							},
							"team.name": {
								allowedOperations: [EFilterOperation.EQ, EFilterOperation.CONT],
								isEnabled: true,
							},
						},
						unlistedFields: EApiControllerGetListQueryUnlistedFields.INHERIT,
					},
					order: {
						fields: {
							createdAt: { isEnabled: true },
							email: { isEnabled: false },
						},
						unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
					},
				},
			},
		},
	},
})
export class PublicUserController {
	constructor(public service: UserService) {}
}
```

The entity metadata still supplies scalar types, constraints, relation targets, and the dynamic query DTO baseline. This route plan narrows that baseline, requires `status` with EQ only, omits `email`, permits a one-hop `team.name` filter, and limits ordering to `createdAt`. The manual response item DTO is compatible; a manual QUERY DTO would not be.

A plan declares relation filters by name. The first crosses two to-one hops, and the second goes through a link entity with no inverse property on the route entity:

```ts
filter: {
	fields: {
		"gameSource.provider.id": {
			allowedOperations: [EFilterOperation.EQ, EFilterOperation.IN],
			isEnabled: true,
			maxValues: 50,
			relationConditions: [{ field: "state", operator: EFilterOperation.EQ, value: EProviderState.ACTIVE }],
		},
	},
	links: {
		category: ApiControllerGetListQueryLink(GameCategoryGameEntity, {
			fields: {
				id: {
					allowedOperations: [EFilterOperation.EQ, EFilterOperation.IN],
					isEnabled: true,
					maxValues: 50,
					relationConditions: [{ field: "state", operator: EFilterOperation.EQ, value: ECategoryState.ACTIVE }],
				},
			},
			source: "game",
			target: "category",
		}),
	},
	unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
},
```

The client sends `gameSource.provider.id[operator]=eq&gameSource.provider.id[value]=...` and `category.id[operator]=in&category.id[values]=...`. A second link to the same table takes its own name, such as `featuredCategory`.

For `missingBehavior: USE_DEFAULT`, also provide `defaultCondition`. Automator inserts that condition only when the client omits the field group; a client group for the same field replaces the default, and the resulting predicates are AND-merged with authorization scope. `BETWEEN` requires exactly two repeated `[values]`; membership accepts 1–100. Typed failures use `FILTER_REQUIRED`, `FILTER_NOT_VALID`, or `ORDER_NOT_VALID`. Route-before subscribers can rewrite the raw query before Automator performs its strict typed parse.

## Nested Generated Routes With Stable Pagination

```ts
@ApiController<GameEntity>({
	entity: GameEntity,
	path: "providers/:providerKey/games",
	pathScope: { parameters: [{ parameter: "providerKey", field: "providerId" }] },
	routes: {
		[EApiRouteType.GET_LIST]: {
			request: {
				[EApiControllerRequestTarget.QUERY]: {
					order: {
						defaultOrder: [
							{ direction: EFilterOrderDirection.DESC, field: "priority" },
							{ direction: EFilterOrderDirection.ASC, field: "id" },
						],
						fields: {
							priority: { isEnabled: true },
						},
						tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: "id" }],
						unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
					},
				},
			},
		},
	},
})
export class ProviderGameController {
	constructor(public service: GameService) {}
}
```

The controller path declares one parameter, so `pathScope` binds it exactly once, for every generated route. `providerKey` is the external path name; `providerId` is the described direct scalar entity field, which leaves the generated bodies. Automator generates its PARAMETERS DTO and Swagger metadata. Row routes also include the normal primary key parameter. Do not add a manual PARAMETERS DTO to a route of this controller.

A GET uses `id AND providerId AND IAM scope`. A GET_LIST uses query predicates `AND providerId AND IAM scope`; incompatible values match nothing instead of overwriting a prior condition. With no client order, the list uses `priority DESC, id ASC` after duplicate removal. A client order replaces the defaults and keeps `id ASC` as a final tie-breaker, making explicit page/limit requests deterministic for an unchanged dataset. `id` remains server-only because it is absent from `fields`.

## Composite Keys

```ts
// GET, PATCH, PUT and DELETE /orders/:tenantId/:id
@ApiController<OrderEntity>({ entity: OrderEntity, path: "orders", routes: {} })
export class OrderController {
	constructor(public service: OrderService) {}
}

// The tenant comes from the path of the controller, on every route: /tenants/:tenantId/orders/:id
@ApiController<OrderEntity>({
	entity: OrderEntity,
	path: "tenants/:tenantId/orders",
	pathScope: { parameters: [{ parameter: "tenantId", field: "tenantId" }] },
	routes: {},
})
export class TenantOrderController {
	constructor(public service: OrderService) {}
}

// A partitioned ledger keyed by id and a microsecond createdAt: /ledger/:id
@ApiController<LedgerEntity>({ entity: LedgerEntity, path: "ledger", rowPath: { fields: ["id"] }, routes: {} })
export class LedgerController {
	constructor(public service: LedgerService) {}
}
```

## Generated Cursor Pagination

```ts
@ApiController<GameEntity>({
	entity: GameEntity,
	path: "brands/:brandId/games",
	pathScope: { parameters: [{ parameter: "brandId", field: "brandId" }] },
	routes: {
		[EApiRouteType.GET_LIST]: {
			request: {
				[EApiControllerRequestTarget.QUERY]: {
					order: {
						defaultOrder: [{ direction: EFilterOrderDirection.DESC, field: "position" }],
						fields: {
							isFeatured: { isEnabled: true },
							position: { isEnabled: true },
						},
						tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: "id" }],
						unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
					},
					pagination: {
						mode: EApiControllerGetListQueryPaginationMode.CURSOR,
					},
				},
			},
		},
	},
})
export class BrandGameController {
	constructor(public service: GameService) {}
}
```

The first request is `GET /brands/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/games?limit=1`. Its response is always flat:

```json
{
	"items": [
		{
			"id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
			"name": "Example Game",
			"position": 42
		}
	],
	"nextCursor": "eyJ2IjoxLCJjIjoiMDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWYwMTIzNDU2Nzg5YWJjZGVmMDEyMzQ1Njc4OWFiY2RlZiIsInZhbHVlcyI6WzQyLCJhYWFhYWFhYS1hYWFhLTRhYWEtOGFhYS1hYWFhYWFhYWFhYWEiXX0",
	"previousCursor": null
}
```

Use `after=<nextCursor>` to continue and `before=<previousCursor>` to go back. Do not send `page`, and do not send both cursor directions. The generated route uses `GameService.getMany`; it stores nothing in the database. Each token is valid only for the same controller route, UUID `brandId`, normalized filters, and effective order. Current HOOKS/IAM scope is recalculated for every request. The response keeps `position` because it participates in the protected raw order tuple.

CURSOR v1 is PostgreSQL-only. Its TypeORM order declarations may be `boolean`; signed `smallint` or `integer`, including increment-generated columns whose PostgreSQL DDL uses `SMALLSERIAL`/`SERIAL`; numeric enums stored as `smallint`/`integer`; signed `bigint`, including increment-generated `BIGSERIAL` DDL, exposed as canonical decimal `BIGINT_STRING`; native `uuid`; or `timestamptz` of precision 0 to 6 or no declared precision, described as `DATE_TIME` (precision 4 to 6 or undeclared pages by six-digit database text). The SERIAL-family names are DDL forms, not TypeORM column type literals. CURSOR requires standard PostgreSQL text parsers. Every other storage type or driver fails closed for CURSOR, while PAGE behavior is unchanged.

A composite primary key lists every component as the final tie-breakers:

```typescript
order: {
	fields: {},
	tieBreakers: [
		{ direction: EFilterOrderDirection.DESC, field: "createdAt" }, // timestamptz(3)
		{ direction: EFilterOrderDirection.ASC, field: "id" },
	],
	unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
},
pagination: { mode: EApiControllerGetListQueryPaginationMode.CURSOR },
```

## Table Inheritance Read Responses

No DTO or option. The child entity files are imported before the controller, and the root declares and describes the discriminator column.

```ts
import "./deposit-detail-card-transfer.entity";
import "./deposit-detail-qr.entity";

import { DepositDetailEntity } from "./deposit-detail.entity";

@ApiController<DepositDetailEntity>({
	entity: DepositDetailEntity,
	name: "DepositDetails",
	path: "deposit-details",
	routes: {
		[EApiRouteType.GET]: {},
		[EApiRouteType.GET_LIST]: {},
	},
})
export class DepositDetailController {
	constructor(public readonly service: DepositDetailService) {}
}
```

GET responds through `DepositDetailGetResponseCardTransferDTO` and its siblings. GET_LIST keeps `DepositDetailGetListPageDTO` over `DepositDetailGetListResponseCardTransferDTO` and its siblings. Columns shared by some variants go on a `@ChildEntity() abstract class`, not on a plain class between the root and the child.

## Route Controls And Validators

```ts
const requireEmailValidator: IApiRequestValidator<UserEntity> = {
	errorType: EErrorStringAction.BAD_REQUEST,
	exception: BadRequestException,
	validationFunction: (payload) => typeof (payload as Partial<UserEntity>).email === "string",
};

@ApiController<UserEntity>({
	entity: UserEntity,
	routes: {
		[EApiRouteType.CREATE]: {
			generation: {
				decorators: [SetMetadata("feature", "user-create")],
			},
			request: {
				[EApiControllerRequestTarget.BODY]: {
					validators: [requireEmailValidator],
				},
			},
		},
		[EApiRouteType.DELETE]: {
			generation: { isEnabled: false },
		},
	},
})
export class UserController {
	constructor(public service: UserService) {}
}
```

## Guard After Authentication

Run a guard after authentication when it needs the authenticated principal. The stock `ThrottlerGuard` tracks `request.ip`, so key the limit by the account with a `getTracker` override:

```ts
@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
	protected async getTracker(request: Record<string, any>): Promise<string> {
		return request.user?.id ?? request.ip;
	}
}

@ApiRouteCustom<AccountEntity>({
	execution: {
		guards: [{ guard: AccountThrottlerGuard, stage: EApiRouteGuardStage.AFTER_AUTHENTICATION }],
	},
	resource: { action: "password.change", entity: AccountEntity },
	response: { status: HttpStatus.NO_CONTENT, type: undefined },
	route: { method: RequestMethod.POST, path: "password/change" },
	security: {
		authentication: { guard: AccessTokenGuard, type: EApiAuthenticationType.ACCOUNT },
	},
	throttling: { default: { limit: 5, ttl: 60_000 } },
})
public changePassword(@Body() body: ChangePasswordDto): Promise<void> {
	return this.service.changePassword(body);
}
```

The chain is `AccessTokenGuard` → `AccountThrottlerGuard` → `ApiAuthorizationGuard`. Generated routes accept the same entry under `routes[EApiRouteType.*].execution.guards`.

## Relations

```ts
@ApiController<PostEntity>({
	entity: PostEntity,
	routes: {
		[EApiRouteType.CREATE]: {
			transaction: {
				mode: EApiFunctionTransactionMode.REQUIRED,
			},
			relations: {
				request: {
					reference: { shape: EApiControllerRelationReferenceShape.SCALAR },
					load: {
						include: { author: true },
						locks: {
							author: { mode: "pessimistic_read" },
						},
					},
				},
				response: {
					reference: { shape: EApiControllerRelationReferenceShape.OBJECT, key: "id" },
					load: {
						include: { author: true },
						relationLoadStrategy: "query",
					},
				},
			},
		},
	},
})
export class PostController {
	constructor(
		public service: PostService,
		public authorService: UserService,
	) {}
}
```

The route-owned transaction keeps author hydration, create, and response reload on one manager. Relation locks require an active transaction and never fall back to an unlocked read.

## Custom Service Command

```ts
@Injectable()
@ApiService({ entity: OrderEntity })
@ApiServiceObservable()
export class OrderService extends ApiServiceBase<OrderEntity> {
	@ApiFunctionCustom<OrderEntity>({
		action: "close-expired",
		entity: OrderEntity,
		transaction: { mode: EApiFunctionTransactionMode.REQUIRED },
	})
	async closeExpired(): Promise<Array<OrderEntity>> {
		const context = this.getApiFunctionContext<OrderEntity>();
		const expired = await context.operations.getMany({
			where: { status: "expired" } as FindOptionsWhere<OrderEntity>,
		});

		for (const order of expired) {
			await context.operations.update({ id: order.id } as FindOptionsWhere<OrderEntity>, { status: "closed" } as DeepPartial<OrderEntity>);
		}

		return expired;
	}
}
```

## Named Transaction Scope and Post-Commit Hook

```ts
await ApiFunctionTransactionScope.runWithDataSource(dataSource, { name: "close-expired-orders" }, async (entityManager) => {
	await orderService.closeExpired();
	await entityManager.getRepository(OrderSweepEntity).save(sweep);
});

@Injectable()
@ApiFunctionSubscriber<OrderEntity>({ entity: OrderEntity })
export class OrderMetricsSubscriber extends ApiFunctionSubscriberBase<OrderEntity> {
	async onAfterCommit(context: IApiSubscriberFunctionTransactionContext): Promise<void> {
		await this.metrics.recordCommittedOperations(context.DATA.matchedEvents.length);
	}
}
```

`runWithEntityManager` is join-only in the current 3.x contract. Post-commit hooks run after the outer owner confirms COMMIT and cannot replace results. Transaction events are payload-free metadata; keep outbox bodies in application-owned state.

## Transaction-Bound Command State

```ts
export const AUTHORITY: unique symbol = Symbol("authority");

await ApiFunctionTransactionScope.runWithDataSource(dataSource, { name: "settle-round" }, async () => {
	ApiFunctionTransactionScope.setValue<IAuthority>(AUTHORITY, authority);
	await roundService.settle(round);
});

// In roundService.settle, a joined REQUIRED/MANDATORY function or step, or a function subscriber of its writes:
const current: IAuthority | undefined = ApiFunctionTransactionScope.getValue<IAuthority>(AUTHORITY);
```

The value is visible only inside that transaction and released at commit or rollback. A transaction of another `DataSource` opened inside sees none. Use `runWithValue(AUTHORITY, narrowed, callback)` to narrow it for one call; it puts back the previous value afterwards.

## After-Commit Callback With a Value

```ts
@Injectable()
@ApiFunctionSubscriber<ChatMessageEntity>({ entity: ChatMessageEntity })
export class ChatMessagePublicationSubscriber extends ApiFunctionSubscriberBase<ChatMessageEntity> {
	async onAfterCreate(context: IApiSubscriberFunctionExecutionContext<ChatMessageEntity, ChatMessageEntity>): Promise<undefined> {
		const message: ChatMessageEntity = context.result;

		ApiFunctionTransactionScope.onAfterCommit(async () => await this.realtime.publish({ id: message.id }));

		return undefined;
	}
}

await ApiFunctionTransactionScope.runWithDataSource(dataSource, { name: "chat-send" }, async (entityManager) => {
	await chatMessageService.create({ text });
	// A savepoint that rolls back drops the callbacks registered inside it; one that is released keeps them for the commit.
	await entityManager.transaction(async () => await chatMessageService.create({ text: echo })).catch(() => undefined);
});
```

The callback runs only after the outermost COMMIT, in registration order. A failing callback leaves the commit in place, the later callbacks still run, and the owner throws `ApiFunctionTransactionPostCommitException` (`COMMITTED`) at the end.

## Selected Native Execution Durations

```ts
import { ApiFunctionTransactionScope, EApiFunctionType, type IApiFunctionTransactionObservationSnapshot } from "@elsikora/nestjs-crud-automator";

// The application supplies a bounded capture function, with transport elsewhere.
declare const capture: (snapshot: Readonly<IApiFunctionTransactionObservationSnapshot>) => void;

await ApiFunctionTransactionScope.runWithDataSource(
	dataSource,
	{
		name: "close-expired-orders",
		observation: {
			selectors: [{ entity: OrderEntity, functionType: EApiFunctionType.UPDATE, methodName: "update" }],
			onSettled: capture,
		},
	},
	async () => await orderService.closeExpired(),
);
```

Each reached generated UPDATE maps to selector index zero. Select an existing decorated helper with `EApiFunctionTransactionTraceType.STEP` and its exact method name in the same way; this does not make it subscriber-observable. The owner delivers bounded immutable scalar records after the best-effort transaction release attempt and terminal hooks, with execution status separate from transaction outcome. Check `droppedCount`, preserve fractional durations and do not sum overlapping records. The callback must capture quickly: its returned asynchronous work is not awaited, but synchronous work still costs time. A preflight rejection or failed startup does not fabricate a sample.

## Function Subscriber With Transaction Expectation

```ts
@Injectable()
@ApiFunctionSubscriber<OrderEntity>({
	entity: OrderEntity,
	transaction: { expectation: EApiFunctionSubscriberTransactionExpectation.REQUIRED },
})
export class OrderAuditSubscriber extends ApiFunctionSubscriberBase<OrderEntity, DeepPartial<OrderEntity>, EApiFunctionSubscriberTransactionExpectation.REQUIRED> {
	async onBeforeCreate(context: TApiSubscriberFunctionBeforeCreateContext<OrderEntity, DeepPartial<OrderEntity>, EApiFunctionSubscriberTransactionExpectation.REQUIRED>): Promise<DeepPartial<OrderEntity>> {
		await context.DATA.eventManager.save(OrderAuditEntity, {
			action: "create",
		});

		return context.result;
	}
}
```

## UPDATE `currentEntity`

```ts
@Injectable()
@ApiFunctionSubscriber<UserEntity>({ entity: UserEntity })
export class UserUpdateSubscriber extends ApiFunctionSubscriberBase<UserEntity> {
	async onBeforeUpdate(context: TApiSubscriberFunctionBeforeUpdateContext<UserEntity>): Promise<TApiFunctionUpdateProperties<UserEntity>> {
		const currentUser = context.DATA.currentEntity;
		const repository = context.DATA.repository;

		if (currentUser.status === UserStatus.LOCKED) {
			throw new ConflictException("USER_LOCKED");
		}

		await repository.exists({ where: { id: currentUser.id } });
		return context.result;
	}
}
```

Automator runs one ordinary decorated GET before this hook. `repository` is manager-bound when a transaction exists and otherwise uses the service base repository. `currentEntity` is detached and frozen only at the top level; do not mutate nested values. A missing row skips `onBeforeUpdate` and runs GET then UPDATE error lifecycle.

## Route Subscriber With Authorization Expectation

```ts
@Injectable()
@ApiRouteSubscriber<OrderEntity>({
	entity: OrderEntity,
	authorization: { expectation: EApiRouteSubscriberAuthorizationExpectation.REQUIRED },
	routes: [EApiRouteType.CREATE],
})
export class OrderRouteAuditSubscriber extends ApiRouteSubscriberBase<OrderEntity, EApiRouteSubscriberAuthorizationExpectation.REQUIRED> {
	async onBeforeCreate(context: TApiSubscriberRouteBeforeCreateContext<OrderEntity, EApiRouteSubscriberAuthorizationExpectation.REQUIRED>): Promise<TApiSubscriberRouteBeforeCreateContext<OrderEntity, EApiRouteSubscriberAuthorizationExpectation.REQUIRED>["result"]> {
		const principal = context.result.authenticationRequest.authorizationDecision.principal;

		await this.auditService.record({
			action: "route-create",
			principalId: principal.id,
		});

		return context.result;
	}
}
```

## Custom Route With Runtime

```ts
@ApiControllerObservable()
@ApiControllerSecurable()
@ApiController<PostEntity>({
	authorization: { defaultMode: EApiAuthorizationMode.HOOKS },
	entity: PostEntity,
	routes: {},
})
export class PostController {
	constructor(public service: PostService) {}

	@ApiRouteCustom<PostEntity>({
		resource: {
			action: "publish",
			entity: PostEntity,
		},
		route: {
			method: RequestMethod.POST,
			path: ":id/publish",
		},
		security: {
			authorization: { mode: EApiAuthorizationMode.HOOKS },
		},
		response: {
			status: HttpStatus.OK,
			type: PostEntity,
		},
	})
	async publish(@Param("id") id: string): Promise<PostEntity> {
		return await this.service.update({ id } as FindOptionsWhere<PostEntity>, { status: "published" } as DeepPartial<PostEntity>);
	}
}
```

## IAM Policy Document Save Validation

```ts
@Injectable()
@ApiRouteSubscriber<PolicyEntity>({ entity: PolicyEntity, routes: [EApiRouteType.CREATE] })
export class PolicySaveSubscriber extends ApiRouteSubscriberBase<PolicyEntity> {
	private readonly validator: ApiAuthorizationIamDocumentValidator = new ApiAuthorizationIamDocumentValidator();

	async onBeforeCreate(context: TApiSubscriberRouteBeforeCreateContext<PolicyEntity>): Promise<TApiSubscriberRouteBeforeCreateContext<PolicyEntity>["result"]> {
		// 400 with one `AUTHORIZATION_POLICY_DOCUMENT_FAILURE_CONSTANT` code per path, such as
		// `document.Statement[0].Condition.NumericEquals["resource.name"]` → `iamPolicyConditionKeyTypeMismatch`.
		this.validator.assertSavable(context.result.body.document, { namespace: context.result.body.namespace });

		return context.result;
	}
}
```

Run it after bootstrap: `resource.*` keys are checked against the `resourceDefinition` fields every IAM controller of the namespace registered. On a DTO, `@IsApiPolicyDocument({ namespace: "admin:item" })` runs the same check as one `isApiPolicyDocument` constraint. A document of more than `AUTHORIZATION_POLICY_DOCUMENT_LIMIT_CONSTANT.MAX_STATEMENTS` (256) statements or `MAX_DOCUMENT_LENGTH` (131,072) JSON characters fails with `iamPolicyDocumentInvalid`, a pattern over `MAX_PATTERN_LENGTH` (2,048) with `iamPolicyPatternInvalid`, and a condition string over `MAX_CONDITION_VALUE_LENGTH` (2,048) with `iamPolicyConditionValueInvalid`.

## IAM Deny Of One Row

```ts
// resourcePath: "admin:item/{id}", fields: [{ path: "resource.id", queryPath: "id", isFilterable: true }]
const document = {
	Statement: [
		{ Action: ["admin:item:*"], Effect: EApiPolicyEffect.ALLOW, Resource: ["admin:item/*"] },
		{ Action: ["admin:item:*"], Effect: EApiPolicyEffect.DENY, Resource: ["admin:item/secret"] },
	],
	Version: "2012-10-17",
};

// GET /items/secret → 403. GET /items/SECRET on a case-insensitive column → 404: the row scope compares id exactly.
// POST /items { id: "secret" } → 403, nothing stored. POST /items { id: "public" } → 201.
// GET /items/a%2Fb → 403: a value that holds "/" names no resource.
```

## IAM Path Keys With One Spelling

```ts
// An enum key under its own type: other spellings answer 400 before IAM.
@PrimaryColumn({ enum: EKind, type: "enum" })
@ApiPropertyDescribe({ description: "kind", enum: EKind, enumName: "EKind", type: EApiPropertyDescribeType.ENUM })
public kind!: EKind;
// Deny Resource "admin:kind/secret": GET /kinds/secret → 403, /kinds/SECRET → 400, /kinds/public → 200.
// The same column described as STRING, or a `time`/`inet`/`set` key, fails at startup.

// A placeholder bound by pathScope reads the bound column with no field mapping.
// path: "tenants/:tenant/items", pathScope: { parameters: [{ field: "tenantCode", parameter: "tenant" }] },
// resourcePath: "admin:item/{tenant}/{id}", fields: [{ path: "resource.id", queryPath: "id", isFilterable: true }]
// Allow Resource "admin:item/acme/*": GET /tenants/acme/items/1 → 200, /tenants/other/items/2 → 403.

// LIKE filters are literal: ?label[operator]=cont&label[value]=%25 lists only labels that hold "%".
```

## IAM Operator Families

```ts
const document: IApiPolicyDocument = {
	Statement: [
		{
			Action: ["admin:item:*"],
			Condition: {
				// Compile into the scope, exactly, on PostgreSQL, MySQL, MariaDB and SQLite.
				DateLessThan: { "resource.publishedAt": "${request.time}" },
				NumericGreaterThanEquals: { "resource.price": "10.50" },
				StringLike: { "resource.slug": "${principal.attributes.prefix, 'public'}-*" },
				// Holds for a row whose owner relation is missing; a NULL column of a present owner takes the base operator.
				StringEqualsIfExists: { "resource.ownerTenant": "${principal.attributes.tenantId}" },
			},
			Effect: EApiPolicyEffect.ALLOW,
			Resource: ["admin:item/*"],
		},
		{
			Action: ["admin:item:*"],
			// Evaluated in memory on every database. Only as sound as `trust proxy`.
			Condition: { NotIpAddress: { "request.sourceIp": "10.0.0.0/8" } },
			Effect: EApiPolicyEffect.DENY,
			Resource: ["*"],
		},
		{
			// Everything but deleting, on the rows of the principal's prefix: a list scopes to `id LIKE 'prefix-%'`.
			Effect: EApiPolicyEffect.ALLOW,
			NotAction: ["admin:item:delete"],
			Resource: ["admin:item/${principal.attributes.prefix, 'none'}-*"],
		},
		{
			// Updating any row but the named one is denied, and an unresolved variable denies the request.
			Action: ["admin:item:update"],
			Effect: EApiPolicyEffect.DENY,
			NotResource: ["admin:item/${principal.attributes.itemId}"],
		},
		{
			// The header name reads in lower case, as Node reads it: this is `request.headers.x-tenant`.
			// A range written IPv4-mapped reads as `10.0.0.0/8` for a request address.
			Action: ["admin:item:*"],
			Condition: { IpAddress: { "request.ip": "::ffff:10.0.0.0/104" }, StringNotEquals: { "request.headers.X-Tenant": "${principal.attributes.tenantId}" } },
			Effect: EApiPolicyEffect.DENY,
			Resource: ["*"],
		},
	],
	Version: "2012-10-17",
};
```

Text no row of a typed placeholder column renders names no row instead of reaching the database: with `resourcePath: "admin:item/{price}"` on a `decimal` column, a Deny of `admin:item/abc` or `admin:item/1e1` keeps every row and an Allow of it lists none. An empty default in a pattern, such as `"admin:item/${principal.attributes.prefix, ''}*"`, is refused at save and at load; give a pattern a default that names no row instead, such as `'none'`.

## IAM Several Values And Set Qualifiers

```ts
// resourceDefinition fields: { path: "resource.noteText", queryPath: "notes.text", isFilterable: true }
const document: IApiPolicyDocument = {
	Statement: [
		{
			Action: ["admin:item:*"],
			Condition: {
				// Any role of the principal is one of these. On no roles this fails: an Allow grants nothing.
				"ForAnyValue:StringEquals": { "principal.roles": ["editor", "owner"] },
				// A list on one column: status IN ('draft', 'live').
				StringEquals: { "resource.status": ["draft", "live"] },
			},
			Effect: EApiPolicyEffect.ALLOW,
			Resource: ["admin:item/*"],
		},
		{
			Action: ["admin:item:*"],
			// Hides rows with a blocked note: kept rows are NOT EXISTS (SELECT 1 FROM notes ... text IN ('blocked')).
			Condition: { "ForAnyValue:StringEquals": { "resource.noteText": "blocked" } },
			Effect: EApiPolicyEffect.DENY,
			Resource: ["*"],
		},
		{
			Action: ["admin:item:read"],
			// Every note is public. Holds on a row with no notes, so require one with ForAnyValue when it must have one.
			Condition: { "ForAllValues:StringEquals": { "resource.noteText": "public" } },
			Effect: EApiPolicyEffect.ALLOW,
			Resource: ["admin:item/*"],
		},
	],
	Version: "2012-10-17",
};
```

## Function Subscriber

```ts
@Injectable()
@ApiFunctionSubscriber({ entity: PostEntity })
export class PostSlugSubscriber extends ApiFunctionSubscriberBase<PostEntity> {
	async onBeforeCreate(context: TApiSubscriberFunctionBeforeCreateContext<PostEntity>): Promise<TApiFunctionCreateProperties<PostEntity>> {
		if (context.result.title) {
			context.result.slug = slugify(context.result.title, { lower: true, strict: true });
		}

		return context.result;
	}
}
```

For a generated create flow with a stricter application-defined service payload, pass it as the second generic to both the base class and before-context helper. Define the payload type yourself; the generic only narrows TypeScript's `context.result` type and does not change validation, transformation, or runtime behavior.

```ts
type PostCreateInput = {
	title: string;
	author: { id: string };
};

export class PostCreateSubscriber extends ApiFunctionSubscriberBase<PostEntity, PostCreateInput> {
	async onBeforeCreate(context: TApiSubscriberFunctionBeforeCreateContext<PostEntity, PostCreateInput>): Promise<PostCreateInput> {
		return context.result;
	}
}
```
