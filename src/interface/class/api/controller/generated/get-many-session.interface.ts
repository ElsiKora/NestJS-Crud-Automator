import type { ApiControllerGeneratedExactOrderCapture } from "@class/api/controller/generated/exact-order-capture.class";
import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { TApiFunctionGetManyProperties } from "@type/decorator/api/function";

export interface IApiControllerGeneratedGetManySession {
	baseProperties: TApiFunctionGetManyProperties<IApiBaseEntity>;
	exactOrderCapture?: ApiControllerGeneratedExactOrderCapture;
	state: {
		candidateProperties?: TApiFunctionGetManyProperties<IApiBaseEntity>;
		isCandidateWhereScoped?: boolean;
		isPrepared: boolean;
	};
	windowWhere?: TApiFunctionGetManyProperties<IApiBaseEntity>["where"];
}
