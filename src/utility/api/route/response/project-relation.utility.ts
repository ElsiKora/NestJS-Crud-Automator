import type { EApiRouteType } from "@enum/decorator/api";
import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerPropertiesRouteBaseRelationsResponse } from "@interface/decorator/api";
import type { Type } from "@nestjs/common";

import { EApiControllerRelationReferenceShape } from "@enum/decorator/api";
import { ApiRouteResponseIsListEnvelope } from "@utility/api/route/response/is-list-envelope.utility";
import { ApiRouteResponseRelationReferenceKeys } from "@utility/api/route/response/reference-keys.utility";
import { EnumIsValue } from "@utility/enum/is-value.utility";
import { ErrorException } from "@utility/error/exception.utility";

/**
 * Projects loaded relation objects into the configured response reference shape.
 * A reference is the target's primary key: `{ id }` for a target keyed by `id` alone, every primary key column for any other target, or the one column `reference.key` names when it is not `id`.
 * To-many relations are projected element by element, so the array itself is preserved.
 * @template E - Entity type that owns the relation configuration.
 * @template R - Response value type.
 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined} relationConfig - Response relation projection configuration.
 * @param {R} response - Response value to project.
 * @param {EApiRouteType} [routeType] - Declared type of the route producing the response.
 * @param {Type<unknown>} [entity] - Entity of the route producing the response, whose relation targets, or those of the child entity a row belongs to, give the primary key; without it, a reference publishes the configured key, `id` by default.
 * @returns {R} Response value with projected relation references.
 */
export function ApiRouteProjectRelationResponse<E extends IApiBaseEntity, R>(relationConfig: IApiControllerPropertiesRouteBaseRelationsResponse<E> | undefined, response: R, routeType?: EApiRouteType, entity?: Type<unknown>): R {
	if (!relationConfig?.load?.include || Object.keys(relationConfig.load.include).length === 0) {
		return response;
	}

	validateResponseReferenceConfig(relationConfig.reference);

	const relationNames: Array<string> = Object.keys(relationConfig.load.include);
	const responses: Array<Record<string, unknown>> = [];

	if (Array.isArray(response)) {
		for (const item of response) {
			if (item === null || typeof item !== "object") {
				continue;
			}

			responses.push(item as Record<string, unknown>);
		}
	} else {
		const responseValue: unknown = response;

		if (ApiRouteResponseIsListEnvelope(responseValue, routeType, entity)) {
			for (const item of responseValue.items) {
				if (item === null || typeof item !== "object") {
					continue;
				}

				responses.push(item as Record<string, unknown>);
			}
		} else if (responseValue !== null && typeof responseValue === "object") {
			responses.push(responseValue as Record<string, unknown>);
		}
	}

	for (const projectedResponse of responses) {
		for (const relationName of relationNames) {
			const relationValue: unknown = projectedResponse[relationName];

			if (relationValue === null || relationValue === undefined || typeof relationValue !== "object") {
				continue;
			}

			// Each row names the entity that owns the relation, which differs between the child entities of a table inheritance root.
			const referenceKeys: ReadonlyArray<string> = ApiRouteResponseRelationReferenceKeys(entity, relationName, relationConfig.reference.key, projectedResponse);

			projectedResponse[relationName] = Array.isArray(relationValue) ? relationValue.map((relationItem: unknown): unknown => projectRelationReference(relationConfig.reference, referenceKeys, relationItem)) : projectRelationReference(relationConfig.reference, referenceKeys, relationValue);
		}
	}

	return response;
}

/**
 * Projects one loaded relation object into the configured reference shape.
 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<IApiBaseEntity>["reference"]} referenceConfig - Response relation reference config.
 * @param {ReadonlyArray<string>} referenceKeys - Properties the reference publishes; SCALAR publishes the first, since startup refuses SCALAR on a reference of several.
 * @param {unknown} relationValue - Loaded relation object, or a value that is returned unchanged.
 * @returns {unknown} Projected relation reference.
 */
function projectRelationReference(referenceConfig: IApiControllerPropertiesRouteBaseRelationsResponse<IApiBaseEntity>["reference"], referenceKeys: ReadonlyArray<string>, relationValue: unknown): unknown {
	if (relationValue === null || relationValue === undefined || typeof relationValue !== "object") {
		return relationValue;
	}

	const relationRecord: Record<string, unknown> = relationValue as Record<string, unknown>;

	if (referenceConfig.shape === EApiControllerRelationReferenceShape.SCALAR) {
		return relationRecord[referenceKeys[0] ?? "id"];
	}

	return Object.fromEntries(referenceKeys.map((referenceKey: string): [string, unknown] => [referenceKey, relationRecord[referenceKey]]));
}

/**
 * Ensures response relation reference settings are valid route configuration.
 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<IApiBaseEntity>["reference"] | undefined} referenceConfig - Response relation reference config.
 * @returns {void}
 */
function validateResponseReferenceConfig(referenceConfig: IApiControllerPropertiesRouteBaseRelationsResponse<IApiBaseEntity>["reference"] | undefined): void {
	if (!referenceConfig) {
		throw ErrorException("Response relation reference config is required when relation loading is configured");
	}

	if (!EnumIsValue(EApiControllerRelationReferenceShape, referenceConfig.shape)) {
		throw ErrorException("Response relation reference shape must be OBJECT or SCALAR");
	}

	if (referenceConfig.key?.length === 0) {
		throw ErrorException("Response relation reference key must not be empty");
	}
}
