import type { EApiControllerGetListQueryPaginationMode } from "@enum/decorator/api";
import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerGetListQueryPlan } from "@interface/class/api/controller/get-list/query";
import type { IApiControllerIdentityPlan } from "@interface/class/api/controller/identity-plan.interface";
import type { IApiControllerPathPlan, IApiControllerPathPlanParameter } from "@interface/class/api/controller/path";
import type { IApiRouteMetadata } from "@interface/decorator/api";
import type { IApiControllerProperties } from "@interface/decorator/api";
import type { IApiEntity } from "@interface/entity";
import type { Type } from "@nestjs/common";
import type { TApiControllerPropertiesRoute } from "@type/decorator/api/controller";
import type { TApiRouteDiscriminatedDtoProperties } from "@type/decorator/api/route";
import type { TApiControllerMethodMap } from "@type/factory/api/controller";

import { ApiControllerGeneratedRouteMetadata } from "@class/api/controller/generated/route-metadata.class";
import { ApiMethod } from "@decorator/api/method.decorator";
import { EApiRouteType } from "@enum/decorator/api";
import { HttpStatus, RequestMethod } from "@nestjs/common";
import { ApiControllerGetErrorFlags, ApiControllerGetErrorResponseDecorators } from "@utility/api/controller/apply/error-responses.utility";
import { ApiControllerBuildRouteDocumentation } from "@utility/api/controller/build-route-documentation.utility";
import { ApiControllerGetListQueryOpenApiDecorators } from "@utility/api/controller/get-list/query";
import { ApiControllerGetResponseDto } from "@utility/api/controller/get/dto.utility";
import { ApiControllerGetErrorStatuses } from "@utility/api/controller/get/error-statuses.utility";
import { ApiControllerPathPlanAssert } from "@utility/api/controller/path";
import { ApiRouteIsDiscriminatedDtoProperties } from "@utility/api/route/discriminator";
import { ErrorException } from "@utility/error/exception.utility";

/**
 * Applies appropriate decorators to controller methods based on the route type.
 * Configures HTTP methods, status codes, paths, and response types for API endpoints.
 * @param {TApiControllerMethodMap<E>[typeof method]} targetMethod - The controller method to apply decorators to
 * @param {IApiEntity<E>} entity - The entity metadata for the controller
 * @param {IApiControllerProperties<E>} properties - Controller configuration properties
 * @param {EApiRouteType} method - The type of route to configure (CREATE, DELETE, GET, etc.)
 * @param {string} methodName - The name of the method being decorated
 * @param {TApiControllerPropertiesRoute<E, typeof method>} routeConfig - Route-specific configuration
 * @param {Array<MethodDecorator> | Array<PropertyDecorator>} decorators - Additional decorators to apply
 * @param {string} schemaPrefix - Schema prefix of the controller that owns the route, from `ApiControllerGetSchemaPrefix`; it starts every generated DTO name
 * @param {IApiControllerGetListQueryPlan} [queryPlan] - Normalized GET_LIST query plan used to emit deep-object filter documentation.
 * @returns {void}
 * @throws {Error} If the method type is not implemented
 * @template E - The entity type
 */
export function ApiControllerApplyDecorators<E extends IApiBaseEntity, M extends EApiControllerGetListQueryPaginationMode = EApiControllerGetListQueryPaginationMode.PAGE>(
	targetMethod: TApiControllerMethodMap<E, M>[typeof method],
	entity: IApiEntity<E>,
	properties: IApiControllerProperties<E>,
	method: EApiRouteType,
	methodName: string,
	routeConfig: TApiControllerPropertiesRoute<E, typeof method>,
	decorators: Array<MethodDecorator> | Array<PropertyDecorator>,
	schemaPrefix: string,
	queryPlan?: IApiControllerGetListQueryPlan,
): void {
	ApiControllerPathPlanAssert(properties);

	ApiControllerApplyDecoratorsWithIdentityPlan(targetMethod, entity, properties, method, methodName, routeConfig, decorators, schemaPrefix, queryPlan);
}

/**
 * Applies generated route decorators with an internal compiled identity plan.
 * @template E - Entity type owned by the generated route.
 * @param {TApiControllerMethodMap<E>[typeof method]} targetMethod - Generated controller method.
 * @param {IApiEntity<E>} entity - Entity metadata.
 * @param {IApiControllerProperties<E>} properties - Controller configuration.
 * @param {EApiRouteType} method - Generated route type.
 * @param {string} methodName - Generated controller method name.
 * @param {TApiControllerPropertiesRoute<E, typeof method>} routeConfig - Route configuration.
 * @param {Array<MethodDecorator> | Array<PropertyDecorator>} decorators - Additional decorators.
 * @param {string} schemaPrefix - Schema prefix of the controller that owns the route, from `ApiControllerGetSchemaPrefix`; it starts every generated DTO name
 * @param {IApiControllerGetListQueryPlan} [queryPlan] - Internal compiled GET_LIST query plan.
 * @param {IApiControllerIdentityPlan} [identityPlan] - Internal compiled GET identity alias plan.
 * @param {IApiControllerPathPlan} [pathPlan] - Internal compiled controller path plan.
 * @returns {void}
 */
export function ApiControllerApplyDecoratorsWithIdentityPlan<E extends IApiBaseEntity, M extends EApiControllerGetListQueryPaginationMode = EApiControllerGetListQueryPaginationMode.PAGE>(
	targetMethod: TApiControllerMethodMap<E, M>[typeof method],
	entity: IApiEntity<E>,
	properties: IApiControllerProperties<E>,
	method: EApiRouteType,
	methodName: string,
	routeConfig: TApiControllerPropertiesRoute<E, typeof method>,
	decorators: Array<MethodDecorator> | Array<PropertyDecorator>,
	schemaPrefix: string,
	queryPlan?: IApiControllerGetListQueryPlan,
	identityPlan?: IApiControllerIdentityPlan,
	pathPlan?: IApiControllerPathPlan,
): void {
	const rowPath: string = pathPlan ? pathPlan.rowParameters.map(({ parameter }: IApiControllerPathPlanParameter): string => `:${parameter}`).join("/") : `:${String(entity.primaryKey?.name)}`;
	const responseDto: TApiRouteDiscriminatedDtoProperties | Type<unknown> | undefined = ApiControllerGetResponseDto(properties, entity, method, routeConfig, schemaPrefix, queryPlan, identityPlan);
	const customDecorators: Array<MethodDecorator> = [...decorators];
	const errorStatuses: Array<number> = ApiControllerGetErrorStatuses(method, routeConfig, (pathPlan?.scopeParameters.length ?? 0) > 0, (pathPlan?.rangeFields.length ?? 0) > 0);

	const errors: NonNullable<IApiRouteMetadata<E>["response"]>["errors"] = ApiControllerGetErrorFlags(errorStatuses);

	switch (method) {
		case EApiRouteType.CREATE: {
			customDecorators.push(ApiMethod({ execution: routeConfig.execution, metadata: createRouteMetadata(properties, routeConfig, method, RequestMethod.POST, "", HttpStatus.CREATED, responseDto, errors) }));

			break;
		}

		case EApiRouteType.DELETE: {
			customDecorators.push(ApiMethod({ execution: routeConfig.execution, metadata: createRouteMetadata(properties, routeConfig, method, RequestMethod.DELETE, rowPath, HttpStatus.NO_CONTENT, undefined, errors) }));

			break;
		}

		case EApiRouteType.GET: {
			customDecorators.push(
				ApiMethod({
					execution: routeConfig.execution,
					metadata: createRouteMetadata(properties, routeConfig, method, RequestMethod.GET, identityPlan ? `:${identityPlan.parameter}` : rowPath, HttpStatus.OK, responseDto, errors),
				}),
			);

			break;
		}

		case EApiRouteType.GET_LIST: {
			if (queryPlan) {
				customDecorators.push(...ApiControllerGetListQueryOpenApiDecorators(queryPlan));
			}

			customDecorators.push(
				ApiMethod({
					execution: routeConfig.execution,
					metadata: createRouteMetadata(properties, routeConfig, method, RequestMethod.GET, "", HttpStatus.OK, responseDto, errors),
				}),
			);

			break;
		}

		case EApiRouteType.PARTIAL_UPDATE: {
			customDecorators.push(ApiMethod({ execution: routeConfig.execution, metadata: createRouteMetadata(properties, routeConfig, method, RequestMethod.PATCH, rowPath, HttpStatus.OK, responseDto, errors) }));

			break;
		}

		case EApiRouteType.UPDATE: {
			customDecorators.push(ApiMethod({ execution: routeConfig.execution, metadata: createRouteMetadata(properties, routeConfig, method, RequestMethod.PUT, rowPath, HttpStatus.OK, responseDto, errors) }));

			break;
		}

		default: {
			throw ErrorException(`Method ${method as string} not implemented`);
		}
	}

	customDecorators.push(...ApiControllerGetErrorResponseDecorators(errorStatuses, routeConfig.documentation?.response?.statuses));

	if (customDecorators.length > 0) {
		for (const decorator of customDecorators) {
			const descriptor: TypedPropertyDescriptor<unknown> | undefined = Reflect.getOwnPropertyDescriptor(targetMethod, methodName);
			decorator(targetMethod, methodName, descriptor ?? { value: targetMethod });
		}
	}
}

/**
 * Creates unified route metadata for a generated controller route.
 * @template E - Entity type owned by the controller.
 * @param {IApiControllerProperties<E>} properties - Controller configuration that owns the generated route.
 * @param {TApiControllerPropertiesRoute<E, EApiRouteType>} routeConfig - Route-specific configuration.
 * @param {EApiRouteType} routeType - CRUD route type being generated.
 * @param {RequestMethod} requestMethod - Nest request method for the route.
 * @param {string} path - Route path segment.
 * @param {HttpStatus} status - Successful HTTP status code.
 * @param {TApiRouteDiscriminatedDtoProperties | Type<unknown> | undefined} responseType - Swagger and serialization response DTO type or discriminated variants.
 * @param {NonNullable<IApiRouteMetadata<E>["response"]>["errors"]} errors - Standard error response flags.
 * @returns {IApiRouteMetadata<E>} Route metadata consumed by ApiMethod and the route runtime.
 */
function createRouteMetadata<E extends IApiBaseEntity>(properties: IApiControllerProperties<E>, routeConfig: TApiControllerPropertiesRoute<E, EApiRouteType>, routeType: EApiRouteType, requestMethod: RequestMethod, path: string, status: HttpStatus, responseType: TApiRouteDiscriminatedDtoProperties | Type<unknown> | undefined, errors: NonNullable<IApiRouteMetadata<E>["response"]>["errors"]): IApiRouteMetadata<E> {
	return ApiControllerGeneratedRouteMetadata.mark({
		documentation: ApiControllerBuildRouteDocumentation({ documentation: routeConfig.documentation, resourceName: properties.name ?? properties.entity.name ?? "UnknownResource", routeType }),
		resource: {
			action: routeType,
			entity: properties.entity as Type<E>,
		},
		response: {
			...(ApiRouteIsDiscriminatedDtoProperties(responseType) ? { discriminator: responseType.discriminator, type: responseType.type } : { type: responseType }),
			errors,
			headers: routeConfig.response?.headers,
			serialization: routeConfig.response?.serialization ?? {
				isEnabled: responseType !== undefined && status !== HttpStatus.NO_CONTENT,
			},
			status,
		},
		route: {
			method: requestMethod,
			path,
			type: routeType,
		},
		security: {
			authentication: routeConfig.security?.authentication,
			authorization: properties.authorization
				? {
						mode: routeConfig.security?.authorization?.mode ?? properties.authorization.defaultMode,
					}
				: undefined,
		},
	});
}
