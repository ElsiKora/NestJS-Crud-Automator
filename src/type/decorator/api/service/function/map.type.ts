import type { EApiFunctionType, EApiFunctionUpdatePersistenceMode } from "@enum/decorator/api";
import type { TApiServiceFunctionDisabledProperties } from "@type/decorator/api/service/function/disabled-properties.type";
import type { TApiServiceFunctionProperties } from "@type/decorator/api/service/function/properties.type";

export type TApiServiceFunctionPropertiesMap = {
	[EApiFunctionType.CUSTOM]?: never;
	[EApiFunctionType.UPDATE]?:
		| ({
				persistenceMode?: EApiFunctionUpdatePersistenceMode;
		  } & TApiServiceFunctionProperties)
		| TApiServiceFunctionDisabledProperties;
} & Partial<Record<Exclude<EApiFunctionType, EApiFunctionType.CUSTOM | EApiFunctionType.UPDATE>, ({ persistenceMode?: never } & TApiServiceFunctionProperties) | TApiServiceFunctionDisabledProperties>>;
