import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { TApiFunctionGetListProperties } from "@type/decorator/api/function";
import type { Repository } from "typeorm";

export interface IApiFunctionGetListExecutorProperties<E extends IApiBaseEntity> {
	constructor: new (...arguments_: Array<unknown>) => unknown;
	entity: new (...arguments_: Array<unknown>) => E;
	properties: TApiFunctionGetListProperties<E>;
	repository: Repository<E>;
	/** Highest total the read reports, for the read of a generated PAGE route; a direct call has none and counts every row. */
	totalCountCeiling?: number;
}
