import "reflect-metadata";

import { createRequire } from "node:module";

import type { EntityManager, FindOptionsWhere, Repository } from "typeorm";

import type {
	IApiAuthorizationCacheMemoryOptions,
	IApiAuthorizationCacheSourceFirstOptions,
	IApiAuthorizationPrincipal,
	IApiAuthorizationPrincipalResolver,
	IApiAuthorizationModuleOptions,
	IApiAuthorizationRequestMetadata,
	IApiAuthorizationPolicySubscriber,
	IApiAuthorizationRuleContext,
	IApiAuthorizationScope,
	IApiBaseEntity,
	IApiControllerPropertiesRouteBase,
	IApiControllerPropertiesRouteBaseTransaction,
	IApiControllerPropertiesRouteGetListQueryFilter,
	IApiControllerPropertiesRouteGetListQueryOrder,
	IApiControllerPropertiesRouteGetListQueryPagination,
	IApiGetListCursorResponseResult,
	IApiRequestValidator,
	IApiRouteExecutionProperties,
	IApiRouteGuardProperties,
	IApiFunctionStepContext,
	IApiFunctionStepProperties,
	IApiFunctionUpdateProperties,
	TApiFunctionProperties,
	TApiServiceProperties,
	TApiServiceFunctionDisabledProperties,
	IApiControllerParametersSource,
	IApiHookPermissionSource,
	IApiSubscriberFunctionExecutionContextData,
	IApiSubscriberFunctionExecutionContextUpdateData,
	IApiSubscriberFunctionTransactionContext,
	IApiSubscriberRoute,
	TApiAuthorizationPolicyBeforeCreateContext,
	TApiAuthorizationPolicyBeforeCreateResult,
	TApiAuthorizationPolicyBeforeGetContext,
	TApiAuthorizationPolicyBeforeGetListContext,
	TApiAuthorizationPolicyBeforeGetListResult,
	TApiAuthorizationPolicyBeforeGetResult,
	TApiAuthorizationPolicyBeforePartialUpdateContext,
	TApiAuthorizationPolicyBeforePartialUpdateResult,
	TApiAuthorizationCacheOptions,
	TApiControllerPropertiesRoute,
	TApiControllerGetListQuery,
	TApiControllerGetListResponse,
	TApiControllerMethodMap,
	TApiSubscriberFunctionBeforeCreateContext,
	TApiSubscriberFunctionBeforeUpdateContext,
	TApiSubscriberFunctionExecutionContextData,
	TApiSubscriberRouteBeforeCreateContext,
	TApiSubscriberRouteAfterGetListContext,
	TApiFunctionTransactionEvent,
	TApiFunctionTransactionOwner,
	TApiGetDefaultStringFormatPropertiesBigIntStringOptions,
	TApiPropertyDescribeProperties,
	TApiRouteDiscriminatedDtoProperties,
} from "../../src/index";

import {
	API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY,
	ApiAuthorizationPolicy,
	ApiAuthorizationPolicyBase,
	ApiPropertyCopy,
	ApiPropertyDescribe,
	ApiRouteValidateDiscriminatedBody,
	ApiFunction,
	ApiFunctionUpdate,
	ApiService,
	ApiFunctionStep,
	ApiFunctionTransactionCommitUnknownOutcomeException,
	ApiFunctionTransactionPostCommitException,
	ApiFunctionTransactionRollbackException,
	ApiFunctionTransactionScope,
	AUTHORIZATION_PRINCIPAL_RESOLVER_TOKEN,
	EApiAuthorizationCacheMode,
	EApiAuthorizationMode,
	EApiAuthorizationPrincipalType,
	EApiControllerGetListQueryFilterMissingBehavior,
	EApiControllerGetListQueryPaginationMode,
	EApiControllerGetListQueryUnlistedFields,
	EApiControllerRequestTarget,
	EApiControllerRelationReferenceShape,
	EApiDtoType,
	EApiFunctionContextStorageKind,
	EApiFunctionSubscriberTransactionExpectation,
	EApiFunctionTransactionEventStatus,
	EApiFunctionTransactionMode,
	EApiFunctionTransactionOutcome,
	EApiFunctionTransactionOwnerKind,
	EApiFunctionTransactionTraceType,
	EApiFunctionType,
	EApiFunctionUpdatePersistenceMode,
	EApiGetDefaultStringFormatPropertiesBigIntStringSign,
	EApiPropertyDescribeType,
	EApiPropertyStringType,
	EApiRouteGuardStage,
	EApiRouteSubscriberAuthorizationExpectation,
	EApiRouteType,
	EErrorStringAction,
	EErrorStringCompositeAction,
	ErrorString,
	EFilterOperation,
	GetDefaultStringFormatProperties,
} from "../../src/index";
import { BadRequestException } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsOptional, IsString, IsUUID } from "class-validator";
import { Entity, PrimaryGeneratedColumn } from "typeorm";
import { describe, expect, it } from "vitest";

class PublicApiUser {
	public id!: string;

	public operator?: { id: string };

	public role?: string;
}

class PublicApiEmailBodyDto {}

class PublicApiStepService {
	@ApiFunctionStep<PublicApiUser>({
		entity: PublicApiUser,
		transaction: {
			mode: EApiFunctionTransactionMode.SUPPORTS,
		},
	})
	public async step(): Promise<void> {
		return await Promise.resolve();
	}
}

class PublicApiPrincipalResolver implements IApiAuthorizationPrincipalResolver {
	public resolve(user: unknown): IApiAuthorizationPrincipal {
		const record: { id?: string; operatorId?: string } = typeof user === "object" && user !== null ? (user as { id?: string; operatorId?: string }) : {};

		return {
			attributes: {
				operatorId: record.operatorId,
			},
			claims: {
				permissions: ["admin.user.create", "admin.user.list", "admin.user.read", "admin.user.update"],
			},
			id: record.id ?? "anonymous",
			roles: ["platform-admin"],
			type: EApiAuthorizationPrincipalType.USER,
		};
	}
}

const publicApiHookPermissionSource: IApiHookPermissionSource = {
	async getPermissions(principal: IApiAuthorizationPrincipal): Promise<ReadonlyArray<string>> {
		const permissions = principal.claims?.permissions;

		return Array.isArray(permissions) ? permissions.filter((permission: unknown): permission is string => typeof permission === "string") : [];
	},
};

@ApiAuthorizationPolicy<PublicApiUser>({ entity: PublicApiUser })
class PublicApiPolicy extends ApiAuthorizationPolicyBase<PublicApiUser> {
	public onBeforeCreate(context: TApiAuthorizationPolicyBeforeCreateContext<PublicApiUser>): TApiAuthorizationPolicyBeforeCreateResult<PublicApiUser> {
		return [
			...this.denyForPermissions(["admin.user.create"], {
				condition: () => context.body.role === "platform-admin",
				priority: 1000,
			}),
			...this.allowForPermissions(["admin.user.create"]),
		];
	}

	public onBeforeGet(_context: TApiAuthorizationPolicyBeforeGetContext<PublicApiUser>): TApiAuthorizationPolicyBeforeGetResult<PublicApiUser> {
		return [
			...this.allowForPermissions(["admin.user.read"], {
				scope: (ruleContext: IApiAuthorizationRuleContext<PublicApiUser>): IApiAuthorizationScope<PublicApiUser> => this.scopeToOperator(ruleContext),
			}),
		];
	}

	public onBeforeGetList(_context: TApiAuthorizationPolicyBeforeGetListContext<PublicApiUser>): TApiAuthorizationPolicyBeforeGetListResult<PublicApiUser> {
		return [...this.allowForPermissions(["admin.user.list"])];
	}

	public onBeforePartialUpdate(context: TApiAuthorizationPolicyBeforePartialUpdateContext<PublicApiUser>): TApiAuthorizationPolicyBeforePartialUpdateResult<PublicApiUser> {
		return [
			...this.denyForPermissions(["admin.user.update"], {
				condition: () => context.body.role === "platform-admin",
				priority: 1000,
			}),
			...this.allowForPermissions(["admin.user.update"]),
		];
	}

	private scopeToOperator(ruleContext: IApiAuthorizationRuleContext<PublicApiUser>): IApiAuthorizationScope<PublicApiUser> {
		const operatorId: unknown = ruleContext.principal.attributes?.operatorId;

		if (typeof operatorId !== "string" || operatorId.length === 0) {
			throw new TypeError("operatorId is required");
		}

		return {
			where: {
				operator: {
					id: operatorId,
				},
			},
		};
	}
}

describe("public API exports (E2E)", () => {
	it("keeps payload-aware authorization and subscriber transaction types available from built dist", async () => {
		const principalResolver: IApiAuthorizationPrincipalResolver = new PublicApiPrincipalResolver();
		const sourceFirstCacheOptions = {
			mode: EApiAuthorizationCacheMode.SOURCE_FIRST,
		} satisfies IApiAuthorizationCacheSourceFirstOptions;
		const memoryCacheOptions: TApiAuthorizationCacheOptions = {
			maxEntries: 100,
			mode: EApiAuthorizationCacheMode.MEMORY,
			ttlMs: 60_000,
		} satisfies IApiAuthorizationCacheMemoryOptions;
		const moduleOptions: IApiAuthorizationModuleOptions = {
			cache: sourceFirstCacheOptions,
			hookPermissionSources: [publicApiHookPermissionSource],
			principalResolver,
		};
		const requestMetadata: IApiAuthorizationRequestMetadata<PublicApiUser> = {
			body: {
				role: "operator-user",
			},
			headers: {
				"x-request-id": "req-1",
			},
			ip: "127.0.0.1",
			parameters: {
				id: "user-1",
			},
		};
		const routeDiscriminatorConfig: TApiRouteDiscriminatedDtoProperties = {
			discriminator: {
				mapping: {
					email: PublicApiEmailBodyDto,
				},
				propertyName: "channel",
			},
			type: [PublicApiEmailBodyDto],
		};
		const routeTransaction = {
			mode: EApiFunctionTransactionMode.REQUIRED,
		} satisfies IApiControllerPropertiesRouteBaseTransaction;
		const typedFilter = {
			fields: {
				role: {
					allowedOperations: [EFilterOperation.EQ],
					isEnabled: true,
					missingBehavior: EApiControllerGetListQueryFilterMissingBehavior.REJECT,
				},
			},
			unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
		} satisfies IApiControllerPropertiesRouteGetListQueryFilter<PublicApiUser>;
		const typedOrder = {
			fields: {
				role: {
					isEnabled: true,
				},
			},
			unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
		} satisfies IApiControllerPropertiesRouteGetListQueryOrder<PublicApiUser>;
		const typedRoute: TApiControllerPropertiesRoute<PublicApiUser, EApiRouteType.GET_LIST> = {
			request: {
				[EApiControllerRequestTarget.QUERY]: {
					filter: typedFilter,
					order: typedOrder,
				},
			},
		};
		const cursorPagination = {
			mode: EApiControllerGetListQueryPaginationMode.CURSOR,
		} satisfies IApiControllerPropertiesRouteGetListQueryPagination<EApiControllerGetListQueryPaginationMode.CURSOR>;
		const cursorRoute: TApiControllerPropertiesRoute<PublicApiUser, EApiRouteType.GET_LIST> = {
			request: {
				[EApiControllerRequestTarget.QUERY]: {
					pagination: cursorPagination,
				},
			},
		};
		const pageQuery: TApiControllerGetListQuery<PublicApiUser> = { limit: 10, page: 1 };
		const cursorQuery: TApiControllerGetListQuery<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR> = { after: "cursor", limit: 10 };
		const cursorResponse: TApiControllerGetListResponse<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR> = { items: [], nextCursor: null, previousCursor: null };
		const directCursorResponse: IApiGetListCursorResponseResult<PublicApiUser> = cursorResponse;
		const cursorRequestMetadata: IApiAuthorizationRequestMetadata<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR> = { query: cursorQuery };
		const cursorValidator: IApiRequestValidator<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR> = {
			errorType: EErrorStringAction.VALIDATION_ERROR,
			exception: BadRequestException,
			validationFunction: (payload: Partial<PublicApiUser> | TApiControllerGetListQuery<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR>): boolean => !("after" in payload && "before" in payload),
		};
		const cursorMethodMap: Partial<TApiControllerMethodMap<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR>> = {};
		const cursorPolicySubscriber: Partial<IApiAuthorizationPolicySubscriber<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR>> = {};
		const cursorRouteSubscriber: Partial<IApiSubscriberRoute<PublicApiUser, EApiRouteSubscriberAuthorizationExpectation.OPTIONAL, EApiControllerGetListQueryPaginationMode.CURSOR>> = {};
		const cursorAfterContext = { result: cursorResponse } as TApiSubscriberRouteAfterGetListContext<PublicApiUser, EApiControllerGetListQueryPaginationMode.CURSOR>;
		const generatedRouteConfig: IApiControllerPropertiesRouteBase<PublicApiUser, EApiRouteType.CREATE> = {
			relations: {
				request: {
					load: {
						include: {
							operator: true,
						},
						locks: {
							operator: {
								mode: "pessimistic_read",
							},
						},
					},
					reference: {
						shape: EApiControllerRelationReferenceShape.SCALAR,
					},
				},
			},
			transaction: routeTransaction,
		};
		const bigintStringOptions: TApiGetDefaultStringFormatPropertiesBigIntStringOptions = {
			sign: EApiGetDefaultStringFormatPropertiesBigIntStringSign.UNSIGNED,
		};
		const autoDtoHiddenProperty = {
			description: "Internal persistence reference",
			exampleValue: "internal-1",
			format: EApiPropertyStringType.STRING,
			isAutoDtoEnabled: false,
			maxLength: 64,
			minLength: 1,
			pattern: "/^.+$/",
			type: EApiPropertyDescribeType.STRING,
		} satisfies TApiPropertyDescribeProperties;
		const stepProperties: IApiFunctionStepProperties<PublicApiUser> = {
			entity: PublicApiUser,
		};
		const stepRepository = {} as Repository<PublicApiUser>;
		const subscriberRepository = {} as Repository<PublicApiUser>;
		const subscriberRequiredData = {
			eventManager: {} as EntityManager,
			repository: subscriberRepository,
		} satisfies TApiSubscriberFunctionExecutionContextData<PublicApiUser, EApiFunctionSubscriberTransactionExpectation.REQUIRED>;
		const subscriberSupportsData = {
			repository: subscriberRepository,
		} satisfies IApiSubscriberFunctionExecutionContextData<PublicApiUser>;
		const subscriberBeforeCreateContext = {
			DATA: subscriberRequiredData,
			ENTITY: new PublicApiUser(),
			FUNCTION_TYPE: EApiFunctionType.CREATE,
			result: {
				role: "operator-user",
			},
		} satisfies TApiSubscriberFunctionBeforeCreateContext<PublicApiUser, Partial<PublicApiUser>, EApiFunctionSubscriberTransactionExpectation.REQUIRED>;
		const currentEntity: Readonly<PublicApiUser> = Object.freeze(Object.assign(new PublicApiUser(), { id: "user-1", role: "operator-user" }));
		const subscriberUpdateData = {
			addCondition: (_where: FindOptionsWhere<PublicApiUser>): void => undefined,
			currentEntity,
			eventManager: subscriberRequiredData.eventManager,
			repository: subscriberRepository,
		} satisfies IApiSubscriberFunctionExecutionContextUpdateData<PublicApiUser>;
		const subscriberBeforeUpdateContext = {
			DATA: subscriberUpdateData,
			ENTITY: new PublicApiUser(),
			FUNCTION_TYPE: EApiFunctionType.UPDATE,
			result: {
				role: "updated-operator",
			},
		} satisfies TApiSubscriberFunctionBeforeUpdateContext<PublicApiUser, Partial<PublicApiUser>, EApiFunctionSubscriberTransactionExpectation.REQUIRED>;
		const stepContext = {
			eventManager: undefined,
			getRepository: <T extends IApiBaseEntity>(_entity: new () => T): Repository<T> => stepRepository as unknown as Repository<T>,
			repository: stepRepository,
		} satisfies IApiFunctionStepContext<PublicApiUser>;
		const stagedRouteGuard = {
			guard: { canActivate: (): boolean => true },
			stage: EApiRouteGuardStage.AFTER_AUTHENTICATION,
		} satisfies IApiRouteGuardProperties;
		const routeExecution = {
			guards: [stagedRouteGuard, { canActivate: (): boolean => true }],
		} satisfies IApiRouteExecutionProperties;
		const transactionOwner: TApiFunctionTransactionOwner = {
			kind: EApiFunctionTransactionOwnerKind.SCOPE,
			name: "public-api",
		};
		const transactionEvent: TApiFunctionTransactionEvent = {
			entityName: PublicApiUser.name,
			functionType: EApiFunctionType.CREATE,
			methodName: "create",
			sequence: 1,
			status: EApiFunctionTransactionEventStatus.SUCCEEDED,
		};
		const transactionContext = {
			DATA: {
				events: [transactionEvent],
				matchedEvents: [transactionEvent],
				transaction: {
					id: "transaction-id",
					owner: transactionOwner,
				},
			},
		} satisfies IApiSubscriberFunctionTransactionContext;
		const builtPackageEntryPath: string = "../../dist/index.js";
		const builtPackageEntry = (await import(builtPackageEntryPath)) as {
			ApiFunctionStep?: unknown;
			ApiFunctionTransactionCommitUnknownOutcomeException?: unknown;
			ApiFunctionTransactionPostCommitException?: unknown;
			ApiFunctionTransactionRollbackException?: unknown;
			ApiFunctionTransactionScope?: unknown;
			EApiFunctionContextStorageKind?: {
				TRANSACTION?: unknown;
			};
			EApiFunctionTransactionEventStatus?: {
				SUCCEEDED?: unknown;
			};
			EApiFunctionTransactionMode?: {
				SUPPORTS?: unknown;
			};
			EApiFunctionTransactionOutcome?: {
				UNKNOWN?: unknown;
			};
			EApiFunctionTransactionOwnerKind?: {
				SCOPE?: unknown;
			};
			EApiFunctionTransactionTraceType?: {
				STEP?: unknown;
			};
			EApiFunctionSubscriberTransactionExpectation?: {
				REQUIRED?: unknown;
			};
			EApiControllerGetListQueryFilterMissingBehavior?: {
				REJECT?: unknown;
			};
			EApiControllerGetListQueryPaginationMode?: {
				CURSOR?: unknown;
				PAGE?: unknown;
			};
			EApiControllerGetListQueryUnlistedFields?: {
				REJECT?: unknown;
			};
			EApiFunctionType?: {
				CREATE?: unknown;
			};
			EApiGetDefaultStringFormatPropertiesBigIntStringSign?: {
				UNSIGNED?: unknown;
			};
			EApiRouteGuardStage?: {
				AFTER_AUTHENTICATION?: unknown;
			};
			EApiRouteSubscriberAuthorizationExpectation?: {
				REQUIRED?: unknown;
			};
			EFilterOperation?: {
				EQ?: unknown;
			};
		};
		// A CommonJS consumer loads the ESM-only build through require(esm)
		const builtCjsPackageEntry = createRequire(import.meta.url)("../../dist/index.js") as {
			ApiFunctionStep?: unknown;
			ApiFunctionTransactionScope?: unknown;
			EApiControllerGetListQueryFilterMissingBehavior?: {
				REJECT?: unknown;
			};
			EApiControllerGetListQueryPaginationMode?: {
				CURSOR?: unknown;
			};
			EApiControllerGetListQueryUnlistedFields?: {
				REJECT?: unknown;
			};
			EApiGetDefaultStringFormatPropertiesBigIntStringSign?: {
				UNSIGNED?: unknown;
			};
		};
		const bigintStringDefaults = GetDefaultStringFormatProperties(EApiPropertyStringType.BIGINT_STRING, bigintStringOptions);
		const resolvedPrincipal: IApiAuthorizationPrincipal = await Promise.resolve(
			principalResolver.resolve({
				id: "user-1",
				operatorId: "operator-1",
			}),
		);
		const routeSubscriberBeforeCreateContext: TApiSubscriberRouteBeforeCreateContext<PublicApiUser, EApiRouteSubscriberAuthorizationExpectation.REQUIRED> = {
			DATA: {} as never,
			ENTITY: new PublicApiUser(),
			ROUTE_TYPE: EApiRouteType.CREATE,
			result: {
				authenticationRequest: {
					authorizationDecision: {
						principal: resolvedPrincipal,
					} as TApiSubscriberRouteBeforeCreateContext<PublicApiUser, EApiRouteSubscriberAuthorizationExpectation.REQUIRED>["result"]["authenticationRequest"]["authorizationDecision"],
					user: {
						id: "user-1",
					},
				},
				body: {
					role: "operator-user",
				},
				headers: {
					"x-request-id": "req-1",
				},
				ip: "127.0.0.1",
			},
		};

		expect(moduleOptions.principalResolver).toBe(principalResolver);
		expect(moduleOptions.cache).toBe(sourceFirstCacheOptions);
		expect(moduleOptions.hookPermissionSources).toEqual([publicApiHookPermissionSource]);
		expect(memoryCacheOptions).toEqual({
			maxEntries: 100,
			mode: EApiAuthorizationCacheMode.MEMORY,
			ttlMs: 60_000,
		});
		expect(requestMetadata.body).toEqual({ role: "operator-user" });
		expect(requestMetadata.parameters).toEqual({ id: "user-1" });
		expect(routeDiscriminatorConfig.discriminator.propertyName).toBe("channel");
		expect(generatedRouteConfig.relations?.request?.load?.locks?.operator?.mode).toBe("pessimistic_read");
		expect(generatedRouteConfig.transaction?.mode).toBe(EApiFunctionTransactionMode.REQUIRED);
		expect(typedRoute.request?.[EApiControllerRequestTarget.QUERY]?.filter).toBe(typedFilter);
		expect(typedRoute.request?.[EApiControllerRequestTarget.QUERY]?.order).toBe(typedOrder);
		expect(cursorPagination.mode).toBe(EApiControllerGetListQueryPaginationMode.CURSOR);
		expect(cursorRoute.request?.[EApiControllerRequestTarget.QUERY]?.pagination).toBe(cursorPagination);
		expect(pageQuery.page).toBe(1);
		expect(cursorQuery.after).toBe("cursor");
		expect(cursorResponse).toEqual({ items: [], nextCursor: null, previousCursor: null });
		expect(directCursorResponse).toBe(cursorResponse);
		expect(cursorRequestMetadata.query).toBe(cursorQuery);
		expect(cursorValidator.validationFunction(cursorQuery)).toBe(true);
		expect(cursorMethodMap).toEqual({});
		expect(cursorPolicySubscriber).toEqual({});
		expect(cursorRouteSubscriber).toEqual({});
		expect(cursorAfterContext.result).toBe(cursorResponse);
		expect(bigintStringDefaults.pattern).toBe(String.raw`/^(0|[1-9]\d{0,19})$/`);
		expect(autoDtoHiddenProperty).toEqual({
			description: "Internal persistence reference",
			exampleValue: "internal-1",
			format: EApiPropertyStringType.STRING,
			isAutoDtoEnabled: false,
			maxLength: 64,
			minLength: 1,
			pattern: "/^.+$/",
			type: EApiPropertyDescribeType.STRING,
		});
		expect(stepProperties.entity).toBe(PublicApiUser);
		expect(subscriberRequiredData.eventManager).toBeDefined();
		expect(subscriberRequiredData.repository).toBe(subscriberRepository);
		expect(subscriberSupportsData.repository).toBe(subscriberRepository);
		expect(subscriberBeforeCreateContext.DATA.eventManager).toBe(subscriberRequiredData.eventManager);
		expect(subscriberBeforeUpdateContext.DATA.currentEntity).toBe(currentEntity);
		expect(subscriberBeforeUpdateContext.DATA.eventManager).toBe(subscriberRequiredData.eventManager);
		expect(routeSubscriberBeforeCreateContext.result.authenticationRequest.authorizationDecision.principal).toBe(resolvedPrincipal);
		expect(stepContext.eventManager).toBeUndefined();
		expect(stepContext.getRepository(PublicApiUser)).toBe(stepRepository);
		expect(stepContext.repository).toBe(stepRepository);
		expect(transactionContext.DATA.events).toEqual([transactionEvent]);
		expect(transactionContext.DATA.transaction.owner).toBe(transactionOwner);
		expect(typeof ApiFunctionTransactionCommitUnknownOutcomeException).toBe("function");
		expect(typeof ApiFunctionTransactionPostCommitException).toBe("function");
		expect(typeof ApiFunctionTransactionRollbackException).toBe("function");
		expect(typeof ApiFunctionTransactionScope).toBe("function");
		expect(typeof builtPackageEntry.ApiFunctionStep).toBe("function");
		expect(typeof builtPackageEntry.ApiFunctionTransactionCommitUnknownOutcomeException).toBe("function");
		expect(typeof builtPackageEntry.ApiFunctionTransactionPostCommitException).toBe("function");
		expect(typeof builtPackageEntry.ApiFunctionTransactionRollbackException).toBe("function");
		expect(typeof builtPackageEntry.ApiFunctionTransactionScope).toBe("function");
		expect(builtPackageEntry).not.toHaveProperty("ApiControllerGetListQueryOpenApiDecorators");
		expect(builtPackageEntry).not.toHaveProperty("ApiControllerGetListCursorRuntime");
		expect(builtPackageEntry).not.toHaveProperty("ApiControllerGeneratedGetManyContract");
		expect(builtPackageEntry).not.toHaveProperty("AtMostOneOfListedPropertiesValidator");
		expect(builtPackageEntry).not.toHaveProperty("DtoGenerateGetListCursorResponse");
		expect(builtPackageEntry).not.toHaveProperty("ApiControllerGetListQueryPlanCompiler");
		expect(builtPackageEntry).not.toHaveProperty("ApiControllerGetListQueryPlanGet");
		expect(builtPackageEntry).not.toHaveProperty("ApiControllerGetListQueryPlanSet");
		expect(builtPackageEntry).not.toHaveProperty("ApiControllerGetListQueryRuntime");
		expect(builtPackageEntry).not.toHaveProperty("ApiFunctionTransactionLifecycle");
		expect(builtPackageEntry).not.toHaveProperty("ApiFunctionTransactionRegistry");
		expect(builtPackageEntry).not.toHaveProperty("ApiFunctionTransactionRuntime");
		expect(builtPackageEntry).not.toHaveProperty("ApplyBigIntStringGetDefaultStringFormatPropertiesOptions");
		expect(builtPackageEntry).not.toHaveProperty("ApplyGetDefaultStringFormatPropertiesCustomizer");
		expect(builtPackageEntry).not.toHaveProperty("CUSTOMIZER_MAP_GET_DEFAULT_STRING_FORMAT_PROPERTIES_API_UTILITY_CONSTANT");
		expect(builtPackageEntry).not.toHaveProperty("EFilterOperand");
		expect(builtPackageEntry).not.toHaveProperty("FILTER_OPERATOR_REGISTRY_CONSTANT");
		expect(builtPackageEntry).not.toHaveProperty("MANUAL_PROPERTY_METADATA_DTO_UTILITY_CONSTANT");
		expect(builtPackageEntry).not.toHaveProperty("ApiRouteOwnerGetName");
		expect(builtPackageEntry).not.toHaveProperty("ApiRouteOwnerSet");
		expect(builtPackageEntry).not.toHaveProperty("ApiRouteGetSelfListingAncestors");
		expect(typeof builtCjsPackageEntry.ApiFunctionStep).toBe("function");
		expect(typeof builtCjsPackageEntry.ApiFunctionTransactionScope).toBe("function");
		expect(builtCjsPackageEntry).not.toHaveProperty("ApiControllerGetListQueryPlanCompiler");
		expect(builtCjsPackageEntry).not.toHaveProperty("ApiControllerGetListQueryRuntime");
		expect(builtCjsPackageEntry).not.toHaveProperty("ApiControllerGeneratedGetManyContract");
		expect(builtCjsPackageEntry).not.toHaveProperty("AtMostOneOfListedPropertiesValidator");
		expect(builtCjsPackageEntry).not.toHaveProperty("DtoGenerateGetListCursorResponse");
		expect(builtCjsPackageEntry).not.toHaveProperty("EFilterOperand");
		expect(builtCjsPackageEntry).not.toHaveProperty("FILTER_OPERATOR_REGISTRY_CONSTANT");
		expect(builtCjsPackageEntry).not.toHaveProperty("ApiRouteOwnerGetName");
		expect(builtCjsPackageEntry).not.toHaveProperty("ApiRouteOwnerSet");
		expect(builtCjsPackageEntry).not.toHaveProperty("ApiRouteGetSelfListingAncestors");
		expect(builtCjsPackageEntry.EApiControllerGetListQueryFilterMissingBehavior?.REJECT).toBe(EApiControllerGetListQueryFilterMissingBehavior.REJECT);
		expect(builtCjsPackageEntry.EApiControllerGetListQueryPaginationMode?.CURSOR).toBe(EApiControllerGetListQueryPaginationMode.CURSOR);
		expect(builtCjsPackageEntry.EApiControllerGetListQueryUnlistedFields?.REJECT).toBe(EApiControllerGetListQueryUnlistedFields.REJECT);
		expect(builtCjsPackageEntry.EApiGetDefaultStringFormatPropertiesBigIntStringSign?.UNSIGNED).toBe(EApiGetDefaultStringFormatPropertiesBigIntStringSign.UNSIGNED);
		expect(builtPackageEntry.EApiControllerGetListQueryFilterMissingBehavior?.REJECT).toBe(EApiControllerGetListQueryFilterMissingBehavior.REJECT);
		expect(builtPackageEntry.EApiControllerGetListQueryPaginationMode?.CURSOR).toBe(EApiControllerGetListQueryPaginationMode.CURSOR);
		expect(builtPackageEntry.EApiControllerGetListQueryUnlistedFields?.REJECT).toBe(EApiControllerGetListQueryUnlistedFields.REJECT);
		expect(builtPackageEntry.EApiFunctionContextStorageKind?.TRANSACTION).toBe(EApiFunctionContextStorageKind.TRANSACTION);
		expect(builtPackageEntry.EApiFunctionSubscriberTransactionExpectation?.REQUIRED).toBe(EApiFunctionSubscriberTransactionExpectation.REQUIRED);
		expect(builtPackageEntry.EApiFunctionTransactionEventStatus?.SUCCEEDED).toBe(EApiFunctionTransactionEventStatus.SUCCEEDED);
		expect(builtPackageEntry.EApiFunctionTransactionMode?.SUPPORTS).toBe(EApiFunctionTransactionMode.SUPPORTS);
		expect(builtPackageEntry.EApiFunctionTransactionOutcome?.UNKNOWN).toBe(EApiFunctionTransactionOutcome.UNKNOWN);
		expect(builtPackageEntry.EApiFunctionTransactionOwnerKind?.SCOPE).toBe(EApiFunctionTransactionOwnerKind.SCOPE);
		expect(builtPackageEntry.EApiFunctionTransactionTraceType?.STEP).toBe(EApiFunctionTransactionTraceType.STEP);
		expect(builtPackageEntry.EApiFunctionType?.CREATE).toBe(EApiFunctionType.CREATE);
		expect(builtPackageEntry.EApiGetDefaultStringFormatPropertiesBigIntStringSign?.UNSIGNED).toBe(EApiGetDefaultStringFormatPropertiesBigIntStringSign.UNSIGNED);
		expect(builtPackageEntry.EApiRouteGuardStage?.AFTER_AUTHENTICATION).toBe(EApiRouteGuardStage.AFTER_AUTHENTICATION);
		expect(routeExecution.guards[0]).toBe(stagedRouteGuard);
		expect(builtPackageEntry.EApiRouteSubscriberAuthorizationExpectation?.REQUIRED).toBe(EApiRouteSubscriberAuthorizationExpectation.REQUIRED);
		expect(builtPackageEntry.EFilterOperation?.EQ).toBe(EFilterOperation.EQ);
		expect(AUTHORIZATION_PRINCIPAL_RESOLVER_TOKEN).toBe("API_AUTHORIZATION_PRINCIPAL_RESOLVER");
		expect(resolvedPrincipal.id).toBe("user-1");
		expect(EApiAuthorizationMode.HOOKS).toBe("hooks");
		expect(new PublicApiPolicy()).toBeInstanceOf(ApiAuthorizationPolicyBase);
		expect(new PublicApiStepService()).toBeInstanceOf(PublicApiStepService);
	});
	it("exports the not valid composite error string action through the package root", (): void => {
		class PublicApiErrorEntity {}

		expect(ErrorString({ entity: PublicApiErrorEntity, property: "email", type: EErrorStringCompositeAction.NOT_VALID })).toBe("PUBLICAPIERRORENTITY_EMAIL_NOT_VALID");
	});

	it("exports UPDATE-only SAVE and PATCH configuration through direct, generic and generated service APIs", async (): Promise<void> => {
		const direct = {
			entity: PublicApiUser,
			persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH,
			transaction: { mode: EApiFunctionTransactionMode.REQUIRED },
		} satisfies IApiFunctionUpdateProperties<PublicApiUser>;
		const generic = {
			...direct,
			type: EApiFunctionType.UPDATE,
		} satisfies TApiFunctionProperties<PublicApiUser>;
		const service = {
			entity: PublicApiUser,
			functions: {
				[EApiFunctionType.UPDATE]: {
					persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH,
					transaction: { mode: EApiFunctionTransactionMode.MANDATORY },
				},
			},
		} satisfies TApiServiceProperties<PublicApiUser>;
		expect(EApiFunctionUpdatePersistenceMode).toEqual({ SAVE: "SAVE", PATCH: "PATCH" });
		expect(typeof ApiFunctionUpdate(direct)).toBe("function");
		expect(typeof ApiFunction(generic)).toBe("function");
		expect(typeof ApiService(service)).toBe("function");
		const builtPackageEntryPath: string = "../../dist/index.js";

		for (const built of [await import(builtPackageEntryPath), createRequire(import.meta.url)(builtPackageEntryPath)] as Array<{
			ApiFunction: typeof ApiFunction;
			ApiFunctionUpdate: typeof ApiFunctionUpdate;
			ApiService: typeof ApiService;
			EApiFunctionUpdatePersistenceMode: typeof EApiFunctionUpdatePersistenceMode;
		}>) {
			expect(built.EApiFunctionUpdatePersistenceMode).toEqual({ SAVE: "SAVE", PATCH: "PATCH" });
			expect(typeof built.ApiFunctionUpdate(direct)).toBe("function");
			expect(typeof built.ApiFunction(generic)).toBe("function");
			expect(typeof built.ApiService(service)).toBe("function");
			expect(typeof built.ApiFunctionUpdate({ entity: PublicApiUser })).toBe("function");
		}
	});

	it("types a disabled generated service function through the package root", (): void => {
		const disabled = { generation: { isEnabled: false } } satisfies TApiServiceFunctionDisabledProperties;
		const service = {
			entity: PublicApiUser,
			functions: { [EApiFunctionType.CREATE]: disabled, [EApiFunctionType.DELETE]: disabled, [EApiFunctionType.UPDATE]: disabled },
		} satisfies TApiServiceProperties<PublicApiUser>;

		expect(typeof ApiService(service)).toBe("function");
	});

	it("exports the discriminated body validation the custom route runs, from built dist", async (): Promise<void> => {
		class PublicApiCommandEmailDto {
			@ApiProperty()
			@IsString()
			public channel!: string;

			@IsEmail()
			public email!: string;

			@IsOptional()
			@IsUUID()
			public ownerId?: string;
		}

		const config = {
			discriminator: { mapping: { email: PublicApiCommandEmailDto }, propertyName: "channel" },
			type: [PublicApiCommandEmailDto],
		} satisfies TApiRouteDiscriminatedDtoProperties;
		const builtPackageEntryPath: string = "../../dist/index.js";

		expect(await ApiRouteValidateDiscriminatedBody(config, { channel: "email", email: "user@example.com" }, "Public API command")).toBeInstanceOf(PublicApiCommandEmailDto);

		for (const built of [await import(builtPackageEntryPath), createRequire(import.meta.url)(builtPackageEntryPath)] as Array<{
			ApiRequestValidationException: new (...arguments_: Array<never>) => Error;
			ApiRouteValidateDiscriminatedBody: typeof ApiRouteValidateDiscriminatedBody;
		}>) {
			const instance: object = await built.ApiRouteValidateDiscriminatedBody(config, { channel: "email", email: "user@example.com" }, "Public API command");
			const unknownError: unknown = await built.ApiRouteValidateDiscriminatedBody(config, { channel: "fax" }, "Public API command").catch((error: unknown): unknown => error);
			const uuidError: unknown = await built.ApiRouteValidateDiscriminatedBody(config, { channel: "email", email: "user@example.com", ownerId: "3F2504E0-4F89-41D3-9A0C-0305E82C3301" }, "Public API command").catch((error: unknown): unknown => error);

			expect(instance).toBeInstanceOf(PublicApiCommandEmailDto);
			expect(unknownError).toBeInstanceOf(BadRequestException);
			expect((unknownError as BadRequestException).getResponse()).toEqual({ error: "Bad Request", message: ["channel has invalid discriminator value. must be one of: 'email'"], statusCode: 400 });
			expect(uuidError).toBeInstanceOf(built.ApiRequestValidationException);
		}
	});

	it("exports the authorization request metadata reader from built dist", async (): Promise<void> => {
		const requestMetadata: Readonly<IApiAuthorizationRequestMetadata<PublicApiUser>> = Object.freeze({ headers: Object.freeze({ "x-request-id": "req-1" }), time: new Date("2026-12-18T10:00:00.000Z") });
		const guardedRequest: Record<string, unknown> = { API_AUTHORIZATION_REQUEST_METADATA: requestMetadata };
		const builtPackageEntryPath: string = "../../dist/index.js";

		for (const built of [await import(builtPackageEntryPath), createRequire(import.meta.url)(builtPackageEntryPath)] as Array<{ AuthorizationRequestMetadataResolveFromRequest: (request?: unknown) => unknown }>) {
			expect(built.AuthorizationRequestMetadataResolveFromRequest(guardedRequest)).toBe(requestMetadata);
			expect(built.AuthorizationRequestMetadataResolveFromRequest({})).toBeUndefined();
			expect(built.AuthorizationRequestMetadataResolveFromRequest()).toBeUndefined();
		}
	});

	it("exports the copy source metadata key and its value type, and keeps the other PARAMETERS DTO keys private, from built dist", async (): Promise<void> => {
		const builtPackageEntryPath: string = "../../dist/index.js";

		for (const built of [await import(builtPackageEntryPath), createRequire(import.meta.url)(builtPackageEntryPath)] as Array<Record<string, unknown>>) {
			expect(built.API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY).toBe("API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY");
			expect(built).not.toHaveProperty("API_CONTROLLER_PARAMETERS_DTO_METADATA_KEY");
			expect(built).not.toHaveProperty("API_CONTROLLER_PARAMETERS_AUTO_COPY_METADATA_KEY");
		}

		@Entity("public_api_source_rows")
		class PublicApiSourceEntity {
			@ApiPropertyDescribe({ description: "publicApiSourceId", type: EApiPropertyDescribeType.UUID })
			@PrimaryGeneratedColumn("uuid")
			public id!: string;
		}

		class PublicApiSourceCopyDto {
			@ApiPropertyCopy({ dtoType: EApiDtoType.PARAMETERS, entity: PublicApiSourceEntity, method: EApiRouteType.GET, propertyName: "id" })
			public sourceId!: string;
		}

		const source: IApiControllerParametersSource | undefined = Reflect.getMetadata(API_CONTROLLER_PARAMETERS_SOURCE_METADATA_KEY, PublicApiSourceCopyDto.prototype, "sourceId") as IApiControllerParametersSource | undefined;

		expect(source?.column.name).toBe("id");
		expect(source?.entityMetadata.name).toBe(PublicApiSourceEntity.name);
	});
});
