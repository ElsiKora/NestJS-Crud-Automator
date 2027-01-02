import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiEntity, IApiEntityColumn } from "@interface/entity";
import type { CanActivate, Type } from "@nestjs/common";
import type { TApiPropertyDescribeProperties } from "@type/decorator/api/property";
import type { FindOptionsWhere } from "typeorm";

import { FILTER_OPERATOR_REGISTRY_CONSTANT } from "@constant/filter";
import { EApiPropertyDescribeType } from "@enum/decorator/api";
import { EFilterOperand, EFilterOperation } from "@enum/filter";
import { BadRequestException } from "@nestjs/common";
import { ApiControllerGetListQueryGetColumnOperationRefusal } from "@utility/api/controller/get-list/query/get-column-operation-refusal.utility";
import { ApiControllerGetListQueryParseValue } from "@utility/api/controller/get-list/query/parse-value.utility";
import { ApiControllerGetListTransformGetFilterMetadata } from "@utility/api/controller/get-list/transform/get-filter-metadata.utility";
import { ApiControllerGetListTransformGetRelationTarget } from "@utility/api/controller/get-list/transform/get-relation-target.utility";
import { ApiControllerGetListTransformOperation } from "@utility/api/controller/get-list/transform/operation.utility";
import { EnumIsValue } from "@utility/enum/is-value.utility";
import { GenerateRelationEntityInformation } from "@utility/generate-relation-entity-information.utility";

/**
 * Transforms query parameters into TypeORM FindOptionsWhere filter objects.
 * Parses query parameters with filter operations and converts them to appropriate database filters.
 * Handles special cases for relation properties.
 * A filter never answers unfiltered: a `<field>[operator]`, `<field>[value]` or `<field>[values]` key that cannot be applied is refused, and any other key is left to the QUERY DTO.
 * @param {Record<string, unknown>} query - The query parameters from the HTTP request
 * @param {IApiEntity<E>} entityMetadata - The entity metadata containing column information
 * @param {Type<CanActivate>} currentGuard - Optional guard used to mirror generated query DTO visibility.
 * @param {ReadonlySet<string>} [publishedFields] - Item properties a manual list response DTO publishes; omitted for a generated response.
 * @param {string} [driverType] - Driver type of the DataSource the list reads, which decides how a LIKE family filter escapes its text.
 * @returns {FindOptionsWhere<E>} The TypeORM filter object for the query
 * @throws {Error} A bad request with `FILTER_NOT_VALID` when a number, uuid or boolean filter value is outside the published schema, a signed 64-bit value is outside its range, or when a filter group is incomplete, carries a value key its operator does not take, names an operation its column cannot answer or a field the route cannot apply, or names a column the list response hides
 * @template E - The entity type
 */
export function ApiControllerGetListTransformFilter<E>(query: Record<string, unknown>, entityMetadata: IApiEntity<E>, currentGuard?: Type<CanActivate>, publishedFields?: ReadonlySet<string>, driverType?: string): FindOptionsWhere<E> {
	const filter: FindOptionsWhere<E> = {};
	const filterRecord: Record<string, unknown> = filter;

	for (const fullKey of Object.keys(query)) {
		if (!fullKey.includes("[")) continue;

		const [key, field]: Array<string> = fullKey.split("[");

		if (!field) continue;

		const cleanField: string = field.replace("]", "");

		// A route-before subscriber clears a key by setting it to undefined.
		if ((cleanField !== "operator" && cleanField !== "value" && cleanField !== "values") || query[fullKey] === undefined) continue;

		const operation: unknown = query[`${String(key)}[operator]`];
		const metadata: TApiPropertyDescribeProperties | undefined = key ? ApiControllerGetListTransformGetFilterMetadata(entityMetadata, key, currentGuard, publishedFields) : undefined;

		if (!key || !metadata || !EnumIsValue(EFilterOperation, operation) || !isPairedGroup(query, key, operation) || query[fullKey] === null) {
			throw new BadRequestException("FILTER_NOT_VALID");
		}

		const column: IApiEntityColumn<unknown> | undefined = readFilterColumn(entityMetadata, key, currentGuard);

		// The QUERY DTO publishes no such operation; a manual one, or a subscriber that wrote it, would reach the database and answer 500.
		if (column && ApiControllerGetListQueryGetColumnOperationRefusal(operation, column) !== undefined) {
			throw new BadRequestException("FILTER_NOT_VALID");
		}

		// The operator of a group with a value is applied from that value's key.
		if (cleanField === "operator" && FILTER_OPERATOR_REGISTRY_CONSTANT.OPERATORS[operation].operand !== EFilterOperand.NONE) continue;

		// A single `[values]` entry is a list of one, as the generated QUERY DTO reads it.
		const value: unknown = cleanField === "values" && !Array.isArray(query[fullKey]) ? [query[fullKey]] : query[fullKey];
		const condition: unknown = ApiControllerGetListTransformOperation(operation, parseFilterValue(operation, value, metadata, column?.type), driverType);
		const [relationName, nestedPropertyName]: Array<string | undefined> = key.split(".");

		if (relationName && nestedPropertyName) {
			filterRecord[relationName] = { ...(filterRecord[relationName] as Record<string, unknown> | undefined), [nestedPropertyName]: condition };
		} else {
			filterRecord[key] = condition;
		}
	}

	return filter;
}

/**
 * Checks a filter group against the operand its operator takes, by the rule the generated QUERY DTO's pairing validator holds.
 * A valueless operator takes no value, a single-value operator one `[value]`, a membership operator at least one `[values]` entry, and a range operator exactly two.
 * @param {Record<string, unknown>} query - The query parameters from the HTTP request
 * @param {string} key - Field of the filter group
 * @param {EFilterOperation} operation - Filter operation of the group
 * @returns {boolean} Whether the group carries the value key and the value count its operator takes
 */
function isPairedGroup(query: Record<string, unknown>, key: string, operation: EFilterOperation): boolean {
	const value: unknown = query[`${key}[value]`];
	const values: unknown = query[`${key}[values]`];
	const valueCount: number = Array.isArray(values) ? values.length : 1;

	switch (FILTER_OPERATOR_REGISTRY_CONSTANT.OPERATORS[operation].operand) {
		case EFilterOperand.NONE: {
			return value === undefined && values === undefined;
		}

		case EFilterOperand.PAIR: {
			return value === undefined && values !== undefined && valueCount === FILTER_OPERATOR_REGISTRY_CONSTANT.PAIR_OPERAND_COUNT;
		}

		case EFilterOperand.VALUE: {
			return value !== undefined && values === undefined && !Array.isArray(value);
		}

		case EFilterOperand.VALUES: {
			return value === undefined && values !== undefined && valueCount >= FILTER_OPERATOR_REGISTRY_CONSTANT.VALUES_MINIMUM_OPERAND_COUNT;
		}
	}
}

/**
 * Parses the number, uuid, enum, boolean, date, and string values of a filter group into the values the query binds; a string value that holds a NUL character is refused.
 * The QUERY DTO reads an empty number as 0 and takes the name of a numeric enum member, so the route parses the text the request carries before any SQL runs. A date-time binds as the Date it names, as on a typed route; a calendar date and a time of day stay text.
 * A boolean binds as a boolean, so each driver compares it with the column in its own stored form, such as `1` and `0` on SQLite.
 * A value outside the published schema of the column answers 400 FILTER_NOT_VALID.
 * @param {EFilterOperation} operation - Filter operation of the group
 * @param {unknown} value - The `[value]` or `[values]` of the group as the request carries it
 * @param {TApiPropertyDescribeProperties} metadata - Describe metadata of the filtered column
 * @param {unknown} columnType - TypeORM type of the filtered column, whose signed 64-bit range a bigint value must keep
 * @returns {unknown} The parsed value, or the value itself for an operation without one and for other column kinds
 */
function parseFilterValue(operation: EFilterOperation, value: unknown, metadata: TApiPropertyDescribeProperties, columnType: unknown): unknown {
	if (operation === EFilterOperation.ISNULL || operation === EFilterOperation.NOTNULL || (metadata.type !== EApiPropertyDescribeType.BOOLEAN && metadata.type !== EApiPropertyDescribeType.DATE && metadata.type !== EApiPropertyDescribeType.ENUM && metadata.type !== EApiPropertyDescribeType.NUMBER && metadata.type !== EApiPropertyDescribeType.STRING && metadata.type !== EApiPropertyDescribeType.UUID)) {
		return value;
	}

	return Array.isArray(value) ? value.map((item: unknown): unknown => ApiControllerGetListQueryParseValue(item, metadata, columnType)) : ApiControllerGetListQueryParseValue(value, metadata, columnType);
}

/**
 * Reads the column a filter field applies to: a column of the entity, or a column of a one-hop to-one relation such as `owner.name`.
 * @template E - The entity type
 * @param {IApiEntity<E>} entityMetadata - The entity metadata containing column information
 * @param {string} field - Filter field.
 * @param {Type<CanActivate>} [currentGuard] - Optional guard used to mirror generated query DTO visibility.
 * @returns {IApiEntityColumn<unknown> | undefined} The column, or undefined when the field names no column.
 */
function readFilterColumn<E>(entityMetadata: IApiEntity<E>, field: string, currentGuard?: Type<CanActivate>): IApiEntityColumn<unknown> | undefined {
	const [relationName, nestedPropertyName]: Array<string | undefined> = field.split(".");

	if (nestedPropertyName === undefined) {
		return entityMetadata.columns.find((column: IApiEntityColumn<E>): boolean => String(column.name) === field) as IApiEntityColumn<unknown> | undefined;
	}

	const relationTarget: IApiBaseEntity | undefined = relationName ? ApiControllerGetListTransformGetRelationTarget(entityMetadata, relationName, currentGuard) : undefined;
	const relationEntityMetadata: IApiEntity<unknown> | undefined = relationTarget ? GenerateRelationEntityInformation(relationTarget) : undefined;

	return relationEntityMetadata?.columns.find((column: IApiEntityColumn<unknown>): boolean => String(column.name) === nestedPropertyName);
}
