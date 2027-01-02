import type { EFilterOperation } from "@enum/filter";
import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerGetListQueryPlan } from "@interface/class/api/controller/get-list/query";
import type { IApiEntity, IApiEntityColumn } from "@interface/entity";
import type { CanActivate, Type } from "@nestjs/common";
import type { TApiPropertyDescribeProperties } from "@type/decorator/api/property";

import { PROPERTY_DESCRIBE_DECORATOR_API_CONSTANT } from "@constant/decorator/api";
import { GET_LIST_QUERY_DTO_FACTORY_CONSTANT } from "@constant/factory-dto-get-list-query.constant";
import { FILTER_COLUMN_OPERATION_CONSTANT } from "@constant/filter";
import { EApiDtoType, EApiPropertyDescribeType, EApiRouteType } from "@enum/decorator/api";
import { ApiControllerGetListIsHiddenColumn } from "@utility/api/controller/get-list/is-hidden-column.utility";
import { ApiControllerGetListIsToOneRelation } from "@utility/api/controller/get-list/is-to-one-relation.utility";
import { ApiControllerGetListQueryGetColumnOperationRefusal } from "@utility/api/controller/get-list/query/get-column-operation-refusal.utility";
import { DtoIsPropertyShouldBeMarked } from "@utility/dto/is/property/should-be-marked.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { GenerateEntityInformation } from "@utility/generate-entity-information.utility";
import { GenerateRelationEntityInformation } from "@utility/generate-relation-entity-information.utility";

/**
 * Resolves metadata-backed GET_LIST filter properties for legacy or normalized-plan DTO generation.
 * A legacy filter leaves out columns the list response hides; a typed plan has already left them out.
 * A legacy property whose column cannot answer every operation of its kind names the ones it can; any other takes the shared enum of its kind.
 * @param {IApiEntity<E>} entityMetadata - Root entity metadata.
 * @param {Array<{isPrimary: boolean; metadata: TApiPropertyDescribeProperties; name: keyof E}>} markedProperties - Legacy metadata-visible root properties.
 * @param {Type<CanActivate>} currentGuard - Active route guard used by legacy visibility checks.
 * @param {IApiControllerGetListQueryPlan} queryPlan - Optional normalized typed query plan.
 * @returns {Array<object>} Filter properties consumed by the dynamic DTO generator.
 * @template E - Root entity type.
 */
export function DtoGenerateGetListQueryProperties<E>(
	entityMetadata: IApiEntity<E>,
	markedProperties: Array<{
		isPrimary: boolean;
		metadata: TApiPropertyDescribeProperties;
		name: keyof E;
	}>,
	currentGuard?: Type<CanActivate>,
	queryPlan?: IApiControllerGetListQueryPlan,
): Array<{
	allowedOperations?: ReadonlyArray<EFilterOperation>;
	entityMetadata: IApiEntity<unknown>;
	maxValues?: number;
	metadata: TApiPropertyDescribeProperties;
	name: string;
}> {
	const queryFilterProperties: Array<{
		allowedOperations?: ReadonlyArray<EFilterOperation>;
		entityMetadata: IApiEntity<unknown>;
		maxValues?: number;
		metadata: TApiPropertyDescribeProperties;
		name: string;
	}> = [];

	if (queryPlan && !queryPlan.filter.isLegacy) {
		for (const field of Object.values(queryPlan.filter.fields)) {
			if (!field.isEnabled) {
				continue;
			}

			const path: Array<string> = field.path.split(".");
			let propertyEntityMetadata: IApiEntity<unknown> = entityMetadata as IApiEntity<unknown>;

			if (field.relationFilter) {
				// A relation filter names the entity of its last column, which no relation of the route entity may lead to directly.
				propertyEntityMetadata = GenerateEntityInformation(field.relationFilter.leafEntity as unknown as IApiBaseEntity);
			} else if (path.length === GET_LIST_QUERY_DTO_FACTORY_CONSTANT.NESTED_FILTER_PATH_SEGMENT_COUNT) {
				const relationColumn: IApiEntityColumn<E> | undefined = entityMetadata.columns.find((column: IApiEntityColumn<E>): boolean => String(column.name) === path[0]);

				if (!relationColumn?.relation?.target) {
					throw ErrorException(`Relation metadata for GET_LIST query field "${field.path}" is unavailable`);
				}

				propertyEntityMetadata = GenerateEntityInformation(relationColumn.relation.target);
			}

			queryFilterProperties.push({
				allowedOperations: field.allowedOperations,
				entityMetadata: propertyEntityMetadata,
				...(field.maxValues === undefined ? {} : { maxValues: field.maxValues }),
				metadata: field.metadata,
				name: field.path,
			});
		}

		return queryFilterProperties;
	}

	for (const property of markedProperties) {
		// A column the list response hides publishes no filter group, so no client can infer its values from which rows match.
		if (ApiControllerGetListIsHiddenColumn(entityMetadata, property.name as string, currentGuard)) continue;

		if (property.metadata.type !== EApiPropertyDescribeType.RELATION) {
			queryFilterProperties.push({
				...readColumnOperations(
					property.metadata,
					entityMetadata.columns.find((column: IApiEntityColumn<E>): boolean => column.name === property.name),
				),
				entityMetadata: entityMetadata as IApiEntity<unknown>,
				metadata: property.metadata,
				name: property.name as string,
			});

			continue;
		}

		const relationColumn: IApiEntityColumn<E> | undefined = entityMetadata.columns.find((column: IApiEntityColumn<E>): boolean => column.name == property.name);

		if (!relationColumn?.relation?.target || !ApiControllerGetListIsToOneRelation(relationColumn)) continue;

		const relationEntityMetadata: IApiEntity<unknown> | undefined = GenerateRelationEntityInformation(relationColumn.relation.target);

		if (!relationEntityMetadata) continue;

		for (const relationProperty of relationEntityMetadata.columns) {
			const relationPropertyName: string = String(relationProperty.name);
			const relationPropertyMetadata: TApiPropertyDescribeProperties | undefined = relationProperty.metadata?.[PROPERTY_DESCRIBE_DECORATOR_API_CONSTANT.METADATA_KEY] as TApiPropertyDescribeProperties | undefined;

			if (!relationPropertyMetadata || relationPropertyMetadata.type === EApiPropertyDescribeType.RELATION || relationPropertyMetadata.type === EApiPropertyDescribeType.OBJECT) continue;

			if (!DtoIsPropertyShouldBeMarked(EApiRouteType.GET_LIST, EApiDtoType.QUERY, relationPropertyName, relationPropertyMetadata, false, currentGuard)) continue;

			if (ApiControllerGetListIsHiddenColumn(entityMetadata, `${property.name as string}.${relationPropertyName}`, currentGuard)) continue;

			queryFilterProperties.push({
				...readColumnOperations(relationPropertyMetadata, relationProperty),
				entityMetadata: relationEntityMetadata,
				metadata: relationPropertyMetadata,
				name: `${property.name as string}.${relationPropertyName}`,
			});
		}
	}

	return queryFilterProperties;
}

/**
 * Lists the operations of a described kind its column can answer, when the column cannot answer all of them.
 * @param {TApiPropertyDescribeProperties} metadata - Describe metadata of the property.
 * @param {Pick<IApiEntityColumn<unknown>, "isArray" | "managedType" | "type"> | undefined} column - The filtered column.
 * @returns {{ allowedOperations?: ReadonlyArray<EFilterOperation> }} The narrowed operations, or nothing when the whole kind applies.
 * @private
 */
function readColumnOperations(metadata: TApiPropertyDescribeProperties, column: Pick<IApiEntityColumn<unknown>, "isArray" | "managedType" | "type"> | undefined): { allowedOperations?: ReadonlyArray<EFilterOperation> } {
	const kindOperations: ReadonlyArray<EFilterOperation> = FILTER_COLUMN_OPERATION_CONSTANT.KIND_OPERATIONS[metadata.type];
	const allowedOperations: ReadonlyArray<EFilterOperation> = column ? kindOperations.filter((operation: EFilterOperation): boolean => ApiControllerGetListQueryGetColumnOperationRefusal(operation, column) === undefined) : kindOperations;

	return allowedOperations.length === kindOperations.length ? {} : { allowedOperations };
}
