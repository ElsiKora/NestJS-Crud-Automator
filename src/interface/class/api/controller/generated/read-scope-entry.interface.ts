import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { TApiAuthorizationScopeWhere } from "@type/class/api/authorization/scope-where.type";
import type { TApiControllerGeneratedScopeFunctionType } from "@type/class/api/controller/generated/scope-function-type.type";

export interface IApiControllerGeneratedReadScopeEntry {
	/** Observes the effective options of a write hydration read and returns the options the read runs with. */
	captureWriteHydrationReadProperties?: (properties: object) => object;
	functionType: TApiControllerGeneratedScopeFunctionType;
	input: object;
	isClaimed: boolean;
	isReadMissed: boolean;
	isWriteHydration: boolean;
	isWriteHydrationReadCaptured: boolean;
	where: TApiAuthorizationScopeWhere<IApiBaseEntity>;
}
