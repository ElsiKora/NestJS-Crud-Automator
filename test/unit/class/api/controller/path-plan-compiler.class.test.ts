import "reflect-metadata";

import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerPathPlan } from "@interface/class/api/controller/path";
import type { IApiEntity, IApiEntityColumn } from "@interface/entity";

import { ApiControllerPathPlanCompiler } from "@class/api/controller/path-plan-compiler.class";
import { PROPERTY_DESCRIBE_DECORATOR_API_CONSTANT } from "@constant/decorator/api";
import { EApiPropertyDescribeType, EApiRouteType } from "@enum/decorator/api";
import { describe, expect, it } from "vitest";

interface IPathPlanEntity extends IApiBaseEntity {
	hidden: string;
	id: string;
	link: string;
	owner: IApiBaseEntity;
	payload: object;
	plain: string;
}

/**
 * Builds an entity column with optional describe metadata.
 * @param {keyof IPathPlanEntity} name - Column name.
 * @param {Record<string, unknown>} [describe] - Describe metadata of the column.
 * @param {Partial<IApiEntityColumn<IPathPlanEntity>>} [overrides] - Other column fields.
 * @returns {IApiEntityColumn<IPathPlanEntity>} Entity column.
 */
function createColumn(name: keyof IPathPlanEntity, describe?: Record<string, unknown>, overrides: Partial<IApiEntityColumn<IPathPlanEntity>> = {}): IApiEntityColumn<IPathPlanEntity> {
	return {
		isPrimary: false,
		metadata: describe ? { [PROPERTY_DESCRIBE_DECORATOR_API_CONSTANT.METADATA_KEY]: describe } : undefined,
		name,
		type: "varchar",
		...overrides,
	};
}

const ENTITY_METADATA: IApiEntity<IPathPlanEntity> = {
	columns: [
		createColumn("id", { description: "id", type: EApiPropertyDescribeType.UUID }, { isPrimary: true, type: "uuid" }),
		createColumn("owner", { description: "owner", type: EApiPropertyDescribeType.RELATION }, { relation: { target: {} as IApiBaseEntity }, type: "many-to-one" }),
		createColumn("plain"),
		createColumn("hidden", { description: "hidden", isAutoDtoEnabled: false, type: EApiPropertyDescribeType.STRING }),
		createColumn("payload", { description: "payload", type: EApiPropertyDescribeType.OBJECT }, { type: "jsonb" }),
		createColumn("link", { description: "link", type: EApiPropertyDescribeType.RELATION }),
	],
	name: "PathPlanEntity",
	primaryKey: undefined,
	tableName: "path_plan_entities",
};

/**
 * Builds a path plan whose controller path binds one entity field.
 * @param {string} field - Entity field bound to the `scope` path parameter.
 * @returns {IApiControllerPathPlan} Path plan.
 */
function createPathPlan(field: string): IApiControllerPathPlan {
	return {
		controllerName: "PathPlanController",
		isDefaultRowPath: false,
		isKeyCovered: true,
		isRowPathDeclared: false,
		primaryFields: ["id"],
		rangeFields: [],
		rowParameters: [{ field: "id", parameter: "id" }],
		scopeParameters: [{ field, parameter: "scope" }],
		signature: "signature",
	};
}

describe("ApiControllerPathPlanCompiler.assertRoute", () => {
	it.each<{ cause: string; field: string; message: string }>([
		{
			cause: "a field that is not a column",
			field: "owner.id",
			message: 'Controller PathPlanController path field "owner.id" is not a column of the controller entity: bind the path parameter to a direct column of the entity, not to a nested path or an unknown name',
		},
		{
			cause: "a relation",
			field: "owner",
			message: 'Controller PathPlanController path field "owner" is a relation, which a path parameter cannot bind: bind a scalar column instead, such as the foreign key column of the relation declared on the entity',
		},
		{
			cause: "a column without describe metadata",
			field: "plain",
			message: 'Controller PathPlanController path field "plain" has no @ApiPropertyDescribe metadata, which the generated get route builds its PARAMETERS DTO from: describe the field with @ApiPropertyDescribe',
		},
		{
			cause: "a column with isAutoDtoEnabled: false",
			field: "hidden",
			message: 'Controller PathPlanController path field "hidden" sets isAutoDtoEnabled: false, which keeps it out of every generated DTO, but the generated get route binds path fields through its generated PARAMETERS DTO: remove isAutoDtoEnabled: false, and disable the field per route and DTO type in its describe properties to keep it out of other DTOs',
		},
		{
			cause: "a column described as object",
			field: "payload",
			message: 'Controller PathPlanController path field "payload" is described as object, which a path parameter cannot carry: bind a field described as a scalar type (boolean, date, enum, number, string or uuid)',
		},
		{
			cause: "a column described as relation",
			field: "link",
			message: 'Controller PathPlanController path field "link" is described as relation, which a path parameter cannot carry: bind a field described as a scalar type (boolean, date, enum, number, string or uuid)',
		},
	])("refuses $cause with its own message", ({ field, message }: { cause: string; field: string; message: string }) => {
		expect(() => {
			ApiControllerPathPlanCompiler.assertRoute(createPathPlan(field), ENTITY_METADATA, EApiRouteType.GET, {} as never);
		}).toThrow(message);
	});
});
