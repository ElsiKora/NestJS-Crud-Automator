import type { ExecutionContext, Type } from "@nestjs/common";
import type { IAuthGuard } from "@nestjs/passport";

import { Inject, Injectable } from "@nestjs/common";

import { ApiController, ApiControllerSecurable, EApiAuthenticationType, EApiAuthorizationMode, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget, EApiRouteType, EFilterOperation, EFilterOrderDirection } from "../../../src/index";

import { E2ePartitionEntryEntity } from "./entity";
import { E2ePartitionEntryService } from "./service";

const DISABLED = { generation: { isEnabled: false } } as const;

export const E2E_PARTITION_POLICY_NAMESPACE: string = "partition:entry";

@Injectable()
export class E2ePartitionAuthGuard implements IAuthGuard {
	public canActivate(context: ExecutionContext): boolean {
		this.getRequest<{ user?: unknown }>(context).user = { id: "user-1" };

		return true;
	}

	public getAuthenticateOptions(_context: ExecutionContext): undefined {
		return undefined;
	}

	public getRequest<TRequest = any>(context: ExecutionContext): TRequest {
		return context.switchToHttp().getRequest();
	}

	public handleRequest<TUser = any>(_error: any, user: any, _info: any, _context: ExecutionContext, _status?: any): TUser {
		return user;
	}

	public async logIn<TRequest extends { logIn: Function } = any>(_request: TRequest): Promise<void> {
		return Promise.resolve();
	}
}

/**
 * Creates a list route over the partitioned entries.
 * @param {string} path - Path of the route; also names its generated DTOs.
 * @param {boolean} isScoped - Whether an IAM policy narrows the route.
 * @returns {Type<unknown>} The controller class.
 */
function createPartitionController(path: string, isScoped: boolean): Type<unknown> {
	const name: string = `E2ePartition${isScoped ? "Scoped" : "Plain"}Controller`;
	const controller: Type<{ service: E2ePartitionEntryService }> = {
		[name]: class {
			public readonly service!: E2ePartitionEntryService;
		},
	}[name] as Type<{ service: E2ePartitionEntryService }>;

	Inject(E2ePartitionEntryService)(controller.prototype as object, "service");
	ApiController<E2ePartitionEntryEntity>({
		...(isScoped
			? {
					authorization: {
						defaultMode: EApiAuthorizationMode.IAM,
						policyNamespace: E2E_PARTITION_POLICY_NAMESPACE,
						resourceDefinition: {
							entity: E2ePartitionEntryEntity,
							fields: [
								{ isFilterable: true, path: "resource.id", queryPath: "id" },
								{ isFilterable: true, path: "resource.transactionCreatedAt", queryPath: "transactionCreatedAt" },
								{ isFilterable: true, path: "resource.transactionState", queryPath: "transaction.state" },
							],
							namespace: E2E_PARTITION_POLICY_NAMESPACE,
							resourcePath: "partition:entry/{id}",
							resourceType: "partition:entry",
						},
					},
				}
			: {}),
		entity: E2ePartitionEntryEntity,
		name,
		path,
		routes: {
			[EApiRouteType.CREATE]: DISABLED,
			[EApiRouteType.DELETE]: DISABLED,
			[EApiRouteType.GET]: DISABLED,
			[EApiRouteType.GET_LIST]: {
				request: {
					[EApiControllerRequestTarget.QUERY]: {
						filter: {
							fields: {
								"transaction.account.code": { allowedOperations: [EFilterOperation.EQ], isEnabled: true },
								"transaction.state": { allowedOperations: [EFilterOperation.EQ], isEnabled: true },
								transactionCreatedAt: { allowedOperations: [EFilterOperation.BETWEEN, EFilterOperation.EQ, EFilterOperation.GTE], isEnabled: true },
							},
							unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
						},
						order: { fields: {}, tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: "id" }], unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT },
					},
				},
				...(isScoped ? { security: { authentication: { guard: E2ePartitionAuthGuard, type: EApiAuthenticationType.USER } } } : {}),
			},
			[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
			[EApiRouteType.UPDATE]: DISABLED,
		},
	} as never)(controller);

	if (isScoped) {
		ApiControllerSecurable()(controller as never);
	}

	return controller;
}

export const E2E_PARTITION_CONTROLLERS: ReadonlyArray<Type<unknown>> = [createPartitionController("partition-entries", false), createPartitionController("partition-entries-scoped", true)];
