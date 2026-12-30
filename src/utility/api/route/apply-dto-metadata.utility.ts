import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerProperties, IApiRouteMetadata, IApiRouteRuntimeProperties } from "@interface/decorator/api";
import type { IApiEntity } from "@interface/entity";
import type { Type } from "@nestjs/common";
import type { TApiControllerPropertiesRoute } from "@type/decorator/api/controller";
import type { TApiRouteDiscriminatedDtoProperties } from "@type/decorator/api/route";

import { REQUEST_WIRE_DTO_CONSTANT } from "@constant/dto/request-wire.constant";
import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { EApiDtoType, EApiRouteType } from "@enum/decorator/api";
import { applyDecorators } from "@nestjs/common";
import { PARAMTYPES_METADATA, ROUTE_ARGS_METADATA, RouteParamtypes } from "@nestjs/common/internal";
import { ApiBody, ApiExtraModels } from "@nestjs/swagger";
import { ApiControllerGetDtoWithPathPlan } from "@utility/api/controller/get/dto.utility";
import { ApiControllerGetSchemaPrefix } from "@utility/api/controller/get/schema-prefix.utility";
import { ApiRouteBuildDiscriminatedDtoOpenApiSchema, ApiRouteIsDiscriminatedDtoProperties, ApiRouteValidateDiscriminatedBodyProperties } from "@utility/api/route/discriminator";
import { ApiRouteCollectDtoWithRegisteredChildren } from "@utility/api/route/dto-collect-with-registered-children.utility";
import { CamelCaseString } from "@utility/camel-case-string.utility";
import { DtoGenerate } from "@utility/dto";
import { DtoRequestWireBindRoute } from "@utility/dto/request-wire/bind";
import { ErrorException } from "@utility/error/exception.utility";
import { GenerateEntityInformation } from "@utility/generate-entity-information.utility";

type TApiRouteRequestDto = TApiRouteDiscriminatedDtoProperties | Type<unknown>;

/**
 * Applies request DTO metadata used by Nest Swagger for custom routes.
 * @template E - Entity type represented by the route metadata.
 * @param {object} target - Controller prototype that owns the custom route.
 * @param {string | symbol} propertyKey - Custom route method name.
 * @param {IApiRouteMetadata<E>} metadata - Route metadata used to resolve generated DTOs.
 * @param {IApiRouteRuntimeProperties<E, undefined>} runtimeProperties - Runtime route config containing dto/autoDto.
 * @param {PropertyDescriptor} descriptor - Custom route method descriptor.
 * @returns {Record<string, Array<unknown>>} The Swagger metadata entries this call added to the handler, per metadata key.
 */
export function ApiRouteApplyDtoMetadata<E extends IApiBaseEntity>(target: object, propertyKey: string | symbol, metadata: IApiRouteMetadata<E>, runtimeProperties: IApiRouteRuntimeProperties<E, undefined>, descriptor: PropertyDescriptor): Record<string, Array<unknown>> {
	const handlerName: string = String(propertyKey);
	const bodyDto: TApiRouteRequestDto | undefined = resolveRequestDto(metadata, runtimeProperties, EApiDtoType.BODY, target.constructor, handlerName);
	const parametersDtoConfig: TApiRouteRequestDto | undefined = resolveRequestDto(metadata, runtimeProperties, EApiDtoType.PARAMETERS, target.constructor, handlerName);
	const queryDtoConfig: TApiRouteRequestDto | undefined = resolveRequestDto(metadata, runtimeProperties, EApiDtoType.QUERY, target.constructor, handlerName);
	const parametersDto: Type<unknown> | undefined = ApiRouteIsDiscriminatedDtoProperties(parametersDtoConfig) ? undefined : parametersDtoConfig;
	const queryDto: Type<unknown> | undefined = ApiRouteIsDiscriminatedDtoProperties(queryDtoConfig) ? undefined : queryDtoConfig;
	const routeArgumentsMetadata: Record<string, { data?: unknown; index?: number }> | undefined = Reflect.getMetadata(ROUTE_ARGS_METADATA, target.constructor, propertyKey) as Record<string, { data?: unknown; index?: number }> | undefined;
	const parameterTypes: Array<unknown> = [...((Reflect.getMetadata(PARAMTYPES_METADATA, target, propertyKey) as Array<unknown> | undefined) ?? [])];
	const bodyArgumentIndex: number | undefined = resolveRouteArgumentIndex(routeArgumentsMetadata, RouteParamtypes.BODY);

	for (const { dto, parameterType } of [
		{ dto: ApiRouteIsDiscriminatedDtoProperties(bodyDto) ? Object : bodyDto, parameterType: RouteParamtypes.BODY },
		{ dto: parametersDto, parameterType: RouteParamtypes.PARAM },
		{ dto: queryDto, parameterType: RouteParamtypes.QUERY },
	]) {
		if (!dto) {
			continue;
		}

		const argumentIndex: number | undefined = parameterType === RouteParamtypes.BODY ? bodyArgumentIndex : resolveRouteArgumentIndex(routeArgumentsMetadata, parameterType);

		if (argumentIndex !== undefined) {
			parameterTypes[argumentIndex] = dto;
		}
	}

	if (parameterTypes.length > 0) {
		Reflect.defineMetadata(PARAMTYPES_METADATA, parameterTypes, target, propertyKey);
	}

	// A configured DTO counts where the route reads it even without an argument: the guard runs the PARAMETERS DTO on the path values.
	// The startup pass binds them again, because a DTO whose `entity` resolves late has no properties yet.
	Reflect.defineMetadata(
		REQUEST_WIRE_DTO_CONSTANT.CONFIGURED_DTOS_METADATA_KEY,
		new Map<EApiDtoType, Array<unknown>>([
			[EApiDtoType.BODY, ApiRouteIsDiscriminatedDtoProperties(bodyDto) ? bodyDto.type : [bodyDto]],
			[EApiDtoType.PARAMETERS, [parametersDto]],
			[EApiDtoType.QUERY, [queryDto]],
		]),
		target,
		propertyKey,
	);
	DtoRequestWireBindRoute(target.constructor, propertyKey);

	const requestDtos: Array<Type<unknown>> = [];

	for (const dto of [bodyDto, parametersDto, queryDto]) {
		if (ApiRouteIsDiscriminatedDtoProperties(dto)) {
			ApiRouteCollectDtoWithRegisteredChildren(requestDtos, dto.type);
		} else if (dto) {
			ApiRouteCollectDtoWithRegisteredChildren(requestDtos, dto);
		}
	}

	const swaggerDecorators: Array<MethodDecorator> = requestDtos.length > 0 ? [ApiExtraModels(...requestDtos)] : [];

	if (ApiRouteIsDiscriminatedDtoProperties(bodyDto)) {
		ApiRouteValidateDiscriminatedBodyProperties(bodyDto, "ApiRouteCustom body");
		swaggerDecorators.push(
			ApiBody({
				schema: ApiRouteBuildDiscriminatedDtoOpenApiSchema(bodyDto, "ApiRouteCustom body"),
			}),
		);
	} else if (bodyDto && bodyArgumentIndex === undefined && !((Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.PARAMETERS, descriptor.value as object) as Array<{ in?: string }> | undefined) ?? []).some((parameter: { in?: string }): boolean => parameter.in === "body")) {
		swaggerDecorators.push(ApiBody({ type: bodyDto }));
	}

	const handler: object = descriptor.value as object;
	const contributionKeys: Array<string> = [SWAGGER_METADATA_CONSTANT.EXTRA_MODELS, SWAGGER_METADATA_CONSTANT.PARAMETERS];
	const before: Array<Array<unknown>> = contributionKeys.map((key: string): Array<unknown> => (Reflect.getOwnMetadata(key, handler) as Array<unknown> | undefined) ?? []);

	if (swaggerDecorators.length > 0) {
		applyDecorators(...swaggerDecorators)(target, propertyKey, descriptor);
	}

	return Object.fromEntries(contributionKeys.map((key: string, index: number): [string, Array<unknown>] => [key, ((Reflect.getOwnMetadata(key, handler) as Array<unknown> | undefined) ?? []).filter((entry: unknown): boolean => !before[index]?.includes(entry))]));
}

/**
 * Resolves an explicitly configured request DTO or a generated DTO when the custom route has a CRUD route type.
 * @template E - Entity type represented by the route metadata.
 * @param {IApiRouteMetadata<E>} metadata - Route metadata used for entity and route type.
 * @param {IApiRouteRuntimeProperties<E, undefined>} runtimeProperties - Runtime route config containing dto/autoDto.
 * @param {Exclude<EApiDtoType, EApiDtoType.RESPONSE>} dtoType - Request DTO target.
 * @param {{ name: string }} controller - Controller class that owns the custom route; its schema prefix starts every generated DTO name.
 * @param {string} controller.name - Controller class name, for the error.
 * @param {string} handlerName - Handler method name; its PascalCase form replaces the route type in generated DTO names, so a custom route never shares names with a generated route of the same type.
 * @returns {TApiRouteRequestDto | undefined} Resolved request DTO.
 * @throws {Error} When the handler name consists of separators only, because the DTO would get no route part in its name.
 */
function resolveRequestDto<E extends IApiBaseEntity>(metadata: IApiRouteMetadata<E>, runtimeProperties: IApiRouteRuntimeProperties<E, undefined>, dtoType: Exclude<EApiDtoType, EApiDtoType.RESPONSE>, controller: { name: string }, handlerName: string): TApiRouteRequestDto | undefined {
	const configuredDto: TApiRouteRequestDto | undefined = runtimeProperties.dto?.[dtoType];

	if (configuredDto) {
		return configuredDto;
	}

	if (!metadata.route.type || !runtimeProperties.autoDto?.[dtoType]) {
		return undefined;
	}

	const routeName: string = CamelCaseString(handlerName);

	if (routeName === "") {
		throw ErrorException(`Handler "${handlerName}" of ${controller.name} leaves nothing for its generated DTO names once separators are removed. Rename the handler`);
	}

	const entity: IApiEntity<E> = GenerateEntityInformation<E>(metadata.resource.entity);

	const controllerProperties: IApiControllerProperties<E> = {
		entity: metadata.resource.entity,
		routes: {},
	};

	const routeConfig: TApiControllerPropertiesRoute<E, typeof metadata.route.type> = {
		...runtimeProperties,
		security: metadata.security,
	} as TApiControllerPropertiesRoute<E, typeof metadata.route.type>;
	const responseType: Array<Type<unknown>> | Type<unknown> | undefined = metadata.response?.type;

	// A response type limits the GET_LIST order fields to the item properties it publishes, as a generated route's manual response DTO does; response variants limit them to the properties all of them publish.
	if (metadata.route.type === EApiRouteType.GET_LIST && dtoType === EApiDtoType.QUERY && !runtimeProperties.dto?.[EApiDtoType.RESPONSE] && responseType && (!Array.isArray(responseType) || responseType.length > 0)) {
		return DtoGenerate(metadata.resource.entity, entity, metadata.route.type, dtoType, ApiControllerGetSchemaPrefix(controller), runtimeProperties.autoDto[dtoType], metadata.security?.authentication?.guard, undefined, undefined, routeName, responseType);
	}

	return ApiControllerGetDtoWithPathPlan(controllerProperties, entity, metadata.route.type, dtoType, routeConfig, ApiControllerGetSchemaPrefix(controller), undefined, undefined, undefined, routeName);
}

/**
 * Resolves an argument index from Nest route argument metadata.
 * @param {Record<string, { data?: unknown; index?: number }> | undefined} routeArgumentsMetadata - Nest route arguments metadata.
 * @param {RouteParamtypes} parameterType - Nest parameter type to find.
 * @returns {number | undefined} Whole-object argument index for the requested parameter type.
 */
function resolveRouteArgumentIndex(routeArgumentsMetadata: Record<string, { data?: unknown; index?: number }> | undefined, parameterType: RouteParamtypes): number | undefined {
	if (!routeArgumentsMetadata) {
		return undefined;
	}

	for (const entry of Object.entries(routeArgumentsMetadata)) {
		const [key, value]: [string, { data?: unknown; index?: number }] = entry;
		const [type]: Array<string> = key.split(":");

		if (type === String(parameterType) && value.data === undefined) {
			return value.index;
		}
	}

	return undefined;
}
