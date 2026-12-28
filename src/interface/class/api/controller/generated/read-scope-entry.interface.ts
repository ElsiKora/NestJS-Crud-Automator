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
	/** Whether the read must find at most one row: a GET whose path names a millisecond of a key column, which several rows answer with `409`. */
	isSoleRead: boolean;
	/** Whether the total of a GET_LIST read counted every matching row; undefined until the read ran. */
	isTotalCountExact?: boolean;
	isWriteHydration: boolean;
	isWriteHydrationReadCaptured: boolean;
	where: TApiAuthorizationScopeWhere<IApiBaseEntity>;
}
