import { REQUEST_WIRE_DTO_CONSTANT } from "@constant/dto/request-wire.constant";
import { EApiDtoType } from "@enum/decorator/api";
import { PARAMTYPES_METADATA, ROUTE_ARGS_METADATA, RouteParamtypes } from "@nestjs/common/internal";
import { DtoRequestWireBindDto } from "@utility/dto/request-wire/bind/dto.utility";

const ARGUMENT_DTO_TYPES: ReadonlyMap<string, EApiDtoType> = new Map<string, EApiDtoType>([
	[String(RouteParamtypes.BODY), EApiDtoType.BODY],
	[String(RouteParamtypes.PARAM), EApiDtoType.PARAMETERS],
	[String(RouteParamtypes.QUERY), EApiDtoType.QUERY],
]);

const REQUEST_PART_NAMES: ReadonlyMap<EApiDtoType, string> = new Map<EApiDtoType, string>([
	[EApiDtoType.BODY, "body"],
	[EApiDtoType.PARAMETERS, "parameters"],
	[EApiDtoType.QUERY, "query"],
]);

/**
 * Binds the request DTO classes of a route handler to the part of the request they are read from with `DtoRequestWireBindDto`:
 * the class of each `@Body()`, `@Query()` and `@Param()` argument, whole or keyed, and the DTOs its route options configure, each variant of a discriminated body included.
 * @param {object} controller - Controller class that holds the route arguments.
 * @param {string | symbol} methodName - Handler method name.
 * @returns {void}
 * @throws {Error} When a DTO class is read both from a JSON body and from a query or a path.
 */
export function DtoRequestWireBindRoute(controller: object, methodName: string | symbol): void {
	const routeArguments: Record<string, { index?: number }> = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, methodName) as Record<string, { index?: number }> | undefined) ?? {};
	const prototype: unknown = (controller as { prototype?: unknown }).prototype;
	const hasPrototype: boolean = typeof prototype === "object" && prototype !== null;
	const parameterTypes: Array<unknown> = hasPrototype ? ((Reflect.getMetadata(PARAMTYPES_METADATA, prototype as object, methodName) as Array<unknown> | undefined) ?? []) : [];
	const configuredDtos: ReadonlyMap<EApiDtoType, Array<unknown>> | undefined = hasPrototype ? (Reflect.getMetadata(REQUEST_WIRE_DTO_CONSTANT.CONFIGURED_DTOS_METADATA_KEY, prototype as object, methodName) as ReadonlyMap<EApiDtoType, Array<unknown>> | undefined) : undefined;

	const bind = (dto: unknown, dtoType: EApiDtoType): void => {
		DtoRequestWireBindDto(dto, dtoType, `the ${String(REQUEST_PART_NAMES.get(dtoType))} of route ${String(methodName)} in controller ${String((controller as { name?: string }).name)}`);
	};

	for (const [key, { index }] of Object.entries(routeArguments)) {
		const dtoType: EApiDtoType | undefined = ARGUMENT_DTO_TYPES.get(key.split(":")[0] ?? "");

		if (dtoType !== undefined && index !== undefined) {
			bind(parameterTypes[index], dtoType);
		}
	}

	for (const [dtoType, dtos] of configuredDtos ?? []) {
		for (const dto of dtos) {
			bind(dto, dtoType);
		}
	}
}
