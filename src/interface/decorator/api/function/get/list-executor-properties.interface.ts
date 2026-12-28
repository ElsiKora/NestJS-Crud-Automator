import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { TApiFunctionGetListProperties } from "@type/decorator/api/function";
import type { Repository } from "typeorm";

export interface IApiFunctionGetListExecutorProperties<E extends IApiBaseEntity> {
	constructor: new (...arguments_: Array<unknown>) => unknown;
	entity: new (...arguments_: Array<unknown>) => E;
	/** Input the caller passed, by which the read of a generated PAGE route is known; `properties` is what subscribers made of it. */
	input: TApiFunctionGetListProperties<E>;
	properties: TApiFunctionGetListProperties<E>;
	repository: Repository<E>;
}
