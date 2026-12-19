import type { EApiRouteType } from "@enum/decorator/api";
import type { IApiControllerPropertiesRouteBaseRelationsResponse } from "@interface/decorator/api";
import type { IApiEntity, IApiEntityColumn } from "@interface/entity";
import type { Type } from "@nestjs/common";
import type { TApiEntityReference } from "@type/api-entity-reference.type";
import type { TApiPropertyDescribeDtoProperties, TApiPropertyDescribeProperties, TApiPropertyDescribePropertiesBaseProperties } from "@type/decorator/api/property";
import type { TTypeOrmColumnMetadataArguments, TTypeOrmEmbeddedMetadataArguments, TTypeOrmMetadataArgumentsStorage, TTypeOrmRelationMetadataArguments, TTypeOrmTableMetadataArguments } from "@type/utility/typeorm";
import type { ObjectLiteral } from "typeorm";

import { PROPERTY_DESCRIBE_DECORATOR_API_CONSTANT } from "@constant/decorator/api";
import { EApiControllerRelationReferenceShape, EApiDtoType, EApiPropertyDescribeType } from "@enum/decorator/api";
import { ApiRouteResponseReferenceKeys } from "@utility/api/route/response/reference-keys.utility";
import { DtoGenerateDecorator } from "@utility/dto/generate/decorator.utility";
import { DtoGenerateRelationResponse } from "@utility/dto/generate/relation-response.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { GenerateEntityInformation } from "@utility/generate-entity-information.utility";
import { GetClassHierarchy } from "@utility/get/class-hierarchy.utility";
import { getMetadataArgsStorage } from "typeorm";

const DEFAULT_REFERENCE_KEY: string = "id";
// Deepest embedded entity nesting searched for a primary key column; TypeORM nests embedded entities only through classes the developer declares.
const MAX_EMBEDDED_DEPTH: number = 8;

/**
 * Describes a relation property of a generated RESPONSE DTO exactly as the route sends it.
 * A top-level key of `relations.response.load.include` is described as the configured reference, which is the target's primary key:
 * `id` for a target keyed by `id` alone, every primary key column for any other target, or the one unique column a `reference.key`
 * other than `id` names. OBJECT describes an object of those keys, SCALAR the value of the one key, and a to-many relation an array of either.
 * Any other relation keeps its describe metadata, because the serializer sends it through that DTO unchanged.
 * Every relation is nullable when TypeORM can return null for it, and required only when the route always loads it:
 * it is included, or eager. This rule replaces any `isRequired` in the describe metadata of the relation.
 * @param {ObjectLiteral} entity - Entity class that owns the relation.
 * @param {IApiEntity<E>} entityMetadata - Metadata of that entity.
 * @param {IApiEntityColumn<E>} column - Relation column of the property.
 * @param {TApiPropertyDescribeProperties} metadata - Describe metadata of the property.
 * @param {EApiRouteType} method - Route type of the generated DTO.
 * @param {string} dtoNameBase - Name of the generated DTO without the `DTO` suffix, which starts the name of a nested reference DTO.
 * @param {string} routeOrigin - Route DTO named in errors, from `DtoSchemaNameGetRouteOrigin`.
 * @param {IApiControllerPropertiesRouteBaseRelationsResponse<E>} [responseRelations] - Response relation config of the route.
 * @returns {TApiPropertyDescribeProperties} Describe metadata that matches the wire value of the property.
 * @throws {Error} When a projected relation has no reference or is lazy, targets an entity with a primary key column inside an embedded entity, is SCALAR over a primary key of several columns, names a `reference.key` that is not unique on the target, or a key it sends is not a described, non-nullable scalar of the related entity
 * @template E - The entity type
 */
export function DtoGetRelationResponseMetadata<E>(entity: ObjectLiteral, entityMetadata: IApiEntity<E>, column: IApiEntityColumn<E>, metadata: TApiPropertyDescribeProperties, method: EApiRouteType, dtoNameBase: string, routeOrigin: string, responseRelations?: IApiControllerPropertiesRouteBaseRelationsResponse<E>): TApiPropertyDescribeProperties {
	const propertyName: string = String(column.name);
	const hierarchy: Array<Type<unknown>> = GetClassHierarchy(entity);
	const relation: TTypeOrmRelationMetadataArguments | undefined = getMetadataArgsStorage().relations.find((candidate: TTypeOrmRelationMetadataArguments): boolean => candidate.propertyName === propertyName && hierarchy.includes(candidate.target as Type<unknown>));

	if (!relation) {
		return metadata;
	}

	const include: Record<string, unknown> = responseRelations?.load?.include ?? {};
	const isToMany: boolean = relation.relationType === "one-to-many" || relation.relationType === "many-to-many";
	const isRequired: boolean = Boolean(include[propertyName]) || relation.options.eager === true;
	const isNullable: boolean = !isToMany && isToOneNullable(hierarchy, relation, column.relation?.target);
	const properties: TApiPropertyDescribePropertiesBaseProperties = withResponseRequired(metadata.properties, method, isRequired);

	const relationName: string = `${String(entityMetadata.name)}.${propertyName} in ${routeOrigin}`;

	if (!responseRelations || !Object.keys(include).includes(propertyName)) {
		return getUnprojectedMetadata(entityMetadata, column, metadata, method, dtoNameBase, relationName, { isEager: relation.options.eager === true, isNullable, isToMany, properties });
	}

	const reference: IApiControllerPropertiesRouteBaseRelationsResponse<E>["reference"] | undefined = responseRelations.reference;

	if (!reference?.shape) {
		throw ErrorException(`Response relation ${relationName} is in relations.response.load.include, so the route must set relations.response.reference with a shape`);
	}

	if (relation.isLazy && include[propertyName]) {
		throw ErrorException(`Response relation ${relationName} is lazy, and a lazy relation cannot be sent as a reference. Make the relation non-lazy or remove it from relations.response.load.include`);
	}

	const description: string = ("description" in metadata ? (metadata.description?.trim() ?? "") : "") || propertyName;
	const base: Record<string, unknown> = { description, isAutoDtoEnabled: metadata.isAutoDtoEnabled, isNullable, properties };
	const array: Record<string, unknown> = isToMany ? { isArray: true, minItems: 0 } : { isArray: false };
	const isScalar: boolean = reference.shape === EApiControllerRelationReferenceShape.SCALAR;
	const targetName: string = String((column.relation?.target as TApiEntityReference | undefined)?.name);

	assertNoEmbeddedPrimaryKey(column, relationName, `remove ${propertyName} from relations.response.load.include`);

	const keys: ReadonlyArray<string> = ApiRouteResponseReferenceKeys(getTargetPrimaryKeys(column), reference.key);

	if (isScalar && keys.length > 1) {
		throw ErrorException(`Response relation ${relationName} cannot be sent as a SCALAR reference, because the primary key of ${targetName} has ${String(keys.length)} columns (${keys.join(", ")}) and a reference is the primary key. Set relations.response.reference.shape to OBJECT, which sends every primary key column, or set relations.response.reference.key to a unique column of ${targetName}`);
	}

	if (keys.length > 1) {
		return { ...base, ...array, dataType: generateReferenceDto(entityMetadata, column, keys, method, dtoNameBase, relationName, description), type: EApiPropertyDescribeType.OBJECT } as TApiPropertyDescribeProperties;
	}

	const key: string = keys[0] ?? DEFAULT_REFERENCE_KEY;
	const keyMetadata: TApiPropertyDescribeProperties = getReferenceKeyMetadata(column, key, relationName);

	if (reference.key !== undefined && reference.key !== DEFAULT_REFERENCE_KEY) {
		assertUniqueReferenceKey(column, reference.key, relationName);
	}

	if (key === DEFAULT_REFERENCE_KEY && keyMetadata.type === EApiPropertyDescribeType.UUID) {
		return (isScalar ? { ...base, ...array, type: EApiPropertyDescribeType.UUID } : { ...base, type: EApiPropertyDescribeType.RELATION }) as TApiPropertyDescribeProperties;
	}

	if (isScalar) {
		return { ...keyMetadata, ...base, ...array };
	}

	return {
		...base,
		...array,
		dataType: DtoGenerateRelationResponse(entityMetadata, method, EApiDtoType.RESPONSE, propertyName, {
			dtoNameBase,
			reference: { createDecorator: (identifierEntity: IApiEntity<E>): PropertyDecorator => DtoGenerateDecorator(keyMetadata, identifierEntity, { isRequired: true, isResponse: true }, method, EApiDtoType.RESPONSE, key), key },
			relationDescription: description,
		}),
		type: EApiPropertyDescribeType.OBJECT,
	} as TApiPropertyDescribeProperties;
}

/**
 * Fails when a relation's target has a primary key column inside an embedded entity, such as `key.at`: the declared metadata a reference is built from does not hold such a column, so the route would send a reference that does not identify the row. References to such a target are not supported.
 * @param {IApiEntityColumn<E>} column - Relation column whose target owns the primary key.
 * @param {string} relationName - Relation named in errors, with its route.
 * @param {string} fix - How the route stops sending the reference.
 * @returns {void}
 * @throws {Error} When a primary key column of the target is inside an embedded entity
 * @template E - The entity type
 */
function assertNoEmbeddedPrimaryKey<E>(column: IApiEntityColumn<E>, relationName: string, fix: string): void {
	const embeddedPrimaryKey: string | undefined = findEmbeddedPrimaryKey(getTargetHierarchy(column.relation?.target), "", 0);

	if (embeddedPrimaryKey !== undefined) {
		const targetName: string = String((column.relation?.target as TApiEntityReference | undefined)?.name);

		throw ErrorException(`Response relation ${relationName} cannot be sent as a reference, because primary key column "${embeddedPrimaryKey}" of ${targetName} is inside an embedded entity, and references to a target with an embedded primary key column are not supported. Key ${targetName} by columns of its own, or ${fix}`);
	}
}

/**
 * Fails when a configured `reference.key` other than `id` does not identify a row of a relation's target: it must be the target's single-column primary key, or carry a single-column unique constraint or index.
 * @param {IApiEntityColumn<E>} column - Relation column whose target owns the key.
 * @param {string} key - Configured reference key.
 * @param {string} relationName - Relation named in errors, with its route.
 * @returns {void}
 * @throws {Error} When the key is not unique on the target
 * @template E - The entity type
 */
function assertUniqueReferenceKey<E>(column: IApiEntityColumn<E>, key: string, relationName: string): void {
	const target: TApiEntityReference | undefined = column.relation?.target;

	if (!target) {
		return;
	}

	const primaryKeys: Array<string> = getTargetPrimaryKeys(column);
	const storage: TTypeOrmMetadataArgumentsStorage = getMetadataArgsStorage();
	const hierarchy: Array<Type<unknown>> = GetClassHierarchy(target);
	const isPrimary: boolean = primaryKeys.length === 1 && primaryKeys[0] === key;
	const isUniqueColumn: boolean = storage.columns.some((candidate: TTypeOrmColumnMetadataArguments): boolean => hierarchy.includes(candidate.target as Type<unknown>) && candidate.propertyName === key && candidate.options.unique === true);
	const isUniqueIndex: boolean = [...storage.uniques, ...storage.indices.filter((index: TTypeOrmMetadataArgumentsStorage["indices"][number]): boolean => index.unique === true)].some((constraint: { columns?: unknown; target: unknown }): boolean => hierarchy.includes(constraint.target as Type<unknown>) && isSingleColumn(constraint.columns, key));

	if (!isPrimary && !isUniqueColumn && !isUniqueIndex) {
		throw ErrorException(`Response relation reference key "${key}" of ${relationName} does not identify a row of ${String(target.name)}: it is not the single-column primary key of ${String(target.name)} and has no single-column unique constraint or index. Remove relations.response.reference.key, so the reference sends the primary key of ${String(target.name)}, or name a unique column`);
	}
}

/**
 * Finds a primary key column declared inside an embedded entity of a class hierarchy, embedded entities nested in embedded entities included.
 * @param {Array<Type<unknown>>} owners - Class, with its parent classes, that holds the embedded entities.
 * @param {string} prefix - Property path of the owners, empty for the entity itself.
 * @param {number} depth - Embedding depth, which stops a self-referencing embedded entity.
 * @returns {string | undefined} Property path of the first such column, such as `key.at`, or nothing when there is none.
 */
function findEmbeddedPrimaryKey(owners: Array<Type<unknown>>, prefix: string, depth: number): string | undefined {
	if (owners.length === 0 || depth > MAX_EMBEDDED_DEPTH) {
		return undefined;
	}

	const storage: TTypeOrmMetadataArgumentsStorage = getMetadataArgsStorage();

	for (const embedded of storage.embeddeds.filter((candidate: TTypeOrmEmbeddedMetadataArguments): boolean => owners.includes(candidate.target as Type<unknown>))) {
		const embeddedType: unknown = embedded.type();
		const embeddedHierarchy: Array<Type<unknown>> = typeof embeddedType === "function" ? GetClassHierarchy(embeddedType) : [];
		const path: string = `${prefix}${embedded.propertyName}`;
		const primaryColumn: TTypeOrmColumnMetadataArguments | undefined = storage.columns.find((candidate: TTypeOrmColumnMetadataArguments): boolean => embeddedHierarchy.includes(candidate.target as Type<unknown>) && candidate.options.primary === true);

		if (primaryColumn) {
			return `${path}.${primaryColumn.propertyName}`;
		}

		const nested: string | undefined = findEmbeddedPrimaryKey(embeddedHierarchy, `${path}.`, depth + 1);

		if (nested !== undefined) {
			return nested;
		}
	}

	return undefined;
}

/**
 * Describes a reference of several key columns as a nested DTO, each column required and described as on the relation target.
 * @param {IApiEntity<E>} entityMetadata - Metadata of the entity that owns the relation.
 * @param {IApiEntityColumn<E>} column - Relation column whose target owns the keys.
 * @param {ReadonlyArray<string>} keys - Properties the reference publishes.
 * @param {EApiRouteType} method - Route type of the generated DTO.
 * @param {string} dtoNameBase - Name of the generated DTO without the `DTO` suffix.
 * @param {string} relationName - Relation named in errors.
 * @param {string} description - Description of the relation property.
 * @returns {Type<unknown>} The reference DTO.
 * @throws {Error} When a key is not a described, non-nullable scalar of the target
 * @template E - The entity type
 */
function generateReferenceDto<E>(entityMetadata: IApiEntity<E>, column: IApiEntityColumn<E>, keys: ReadonlyArray<string>, method: EApiRouteType, dtoNameBase: string, relationName: string, description: string): Type<unknown> {
	const references: Array<{ key: string; metadata: TApiPropertyDescribeProperties }> = keys.map((key: string): { key: string; metadata: TApiPropertyDescribeProperties } => ({ key, metadata: getReferenceKeyMetadata(column, key, relationName) }));

	return DtoGenerateRelationResponse(entityMetadata, method, EApiDtoType.RESPONSE, String(column.name), {
		dtoNameBase,
		references: references.map(({ key, metadata: keyMetadata }: { key: string; metadata: TApiPropertyDescribeProperties }) => ({ createDecorator: (identifierEntity: IApiEntity<E>): PropertyDecorator => DtoGenerateDecorator(keyMetadata, identifierEntity, { isRequired: true, isResponse: true }, method, EApiDtoType.RESPONSE, key), key })),
		relationDescription: description,
	});
}

/**
 * Returns the describe metadata of a reference key on the related entity, without its route settings and array options.
 * @param {IApiEntityColumn<E>} column - Relation column whose target owns the key.
 * @param {string} key - Reference key.
 * @param {string} relationName - Relation named in errors.
 * @returns {TApiPropertyDescribeProperties} Scalar describe metadata of the key.
 * @throws {Error} When the key is not a described, non-nullable scalar of the related entity
 * @template E - The entity type
 */
function getReferenceKeyMetadata<E>(column: IApiEntityColumn<E>, key: string, relationName: string): TApiPropertyDescribeProperties {
	const targetEntity: TApiEntityReference | undefined = column.relation?.target;
	const targetName: string = String(targetEntity?.name);
	const targetColumns: Array<IApiEntityColumn<unknown>> = getTargetColumns(column);

	const keyColumn: IApiEntityColumn<unknown> | undefined = targetColumns.find((candidate: IApiEntityColumn<unknown>): boolean => candidate.name === key);
	const keyMetadata: TApiPropertyDescribeProperties | undefined = keyColumn?.metadata?.[PROPERTY_DESCRIBE_DECORATOR_API_CONSTANT.METADATA_KEY] as TApiPropertyDescribeProperties | undefined;

	if (!keyColumn || !keyMetadata) {
		throw ErrorException(`Response relation reference key "${key}" of ${relationName} must be described with @ApiPropertyDescribe on ${targetName}`);
	}

	if (keyColumn.relation || keyMetadata.type === EApiPropertyDescribeType.OBJECT || keyMetadata.type === EApiPropertyDescribeType.RELATION || ("isArray" in keyMetadata && keyMetadata.isArray === true)) {
		throw ErrorException(`Response relation reference key "${key}" of ${relationName} must be a scalar property of ${targetName}`);
	}

	if (keyMetadata.isNullable === true) {
		throw ErrorException(`Response relation reference key "${key}" of ${relationName} must not be nullable on ${targetName}, because a reference identifies the related row`);
	}

	const { isArray, isAutoDtoEnabled, isNullable, isUniqueItems, maxItems, minItems, properties, ...scalarMetadata }: Record<string, unknown> = keyMetadata;

	return scalarMetadata as TApiPropertyDescribeProperties;
}

/**
 * Returns the columns of a relation's target.
 * @param {IApiEntityColumn<E>} column - Relation column.
 * @returns {Array<IApiEntityColumn<unknown>>} The target's columns, none when the target is unknown.
 * @template E - The entity type
 */
function getTargetColumns<E>(column: IApiEntityColumn<E>): Array<IApiEntityColumn<unknown>> {
	return column.relation ? GenerateEntityInformation<unknown>(column.relation.target).columns : [];
}

/**
 * Returns a relation target with its parent classes, resolving a target declared by entity name through the TypeORM tables.
 * @param {TApiEntityReference} [target] - Relation target.
 * @returns {Array<Type<unknown>>} The target class and its parent classes, none when the target is unknown.
 */
function getTargetHierarchy(target?: TApiEntityReference): Array<Type<unknown>> {
	const declaredHierarchy: Array<Type<unknown>> = GetClassHierarchy(target);

	return declaredHierarchy.length > 0 ? declaredHierarchy : GetClassHierarchy(getMetadataArgsStorage().tables.find((table: TTypeOrmTableMetadataArguments): boolean => (table.target as Type<unknown>).name === target?.name)?.target);
}

/**
 * Returns the primary key properties of a relation's target, in declaration order.
 * @param {IApiEntityColumn<E>} column - Relation column.
 * @returns {Array<string>} Primary key properties, none when the target is unknown.
 * @template E - The entity type
 */
function getTargetPrimaryKeys<E>(column: IApiEntityColumn<E>): Array<string> {
	return getTargetColumns(column)
		.filter((candidate: IApiEntityColumn<unknown>): boolean => candidate.isPrimary)
		.map((candidate: IApiEntityColumn<unknown>): string => String(candidate.name));
}

/**
 * Describes a `RELATION` property the route does not project. An eager one outside `include` reaches the wire on every
 * read, through its relation DTO, which holds its reference: the target's primary key. That is `id` for a target keyed by `id`
 * alone, and every primary key column for any other target, such as one keyed by `(region, code)` or `(id, createdAt)`.
 * @param {IApiEntity<E>} entityMetadata - Metadata of the entity that owns the relation.
 * @param {IApiEntityColumn<E>} column - Relation column of the property.
 * @param {TApiPropertyDescribeProperties} metadata - Describe metadata of the property.
 * @param {EApiRouteType} method - Route type of the generated DTO.
 * @param {string} dtoNameBase - Name of the generated DTO without the `DTO` suffix.
 * @param {string} relationName - Relation named in errors.
 * @param {{ isEager: boolean; isNullable: boolean; isToMany: boolean; properties: TApiPropertyDescribePropertiesBaseProperties }} wire - Whether the relation is eager, nullable or to-many, and its route properties.
 * @param {boolean} wire.isEager - Whether TypeORM loads it on every read.
 * @param {boolean} wire.isNullable - Whether TypeORM can return null for it.
 * @param {boolean} wire.isToMany - Whether it holds several rows.
 * @param {TApiPropertyDescribePropertiesBaseProperties} wire.properties - Route properties with the response requirement.
 * @returns {TApiPropertyDescribeProperties} Describe metadata that matches the wire value of the property.
 * @throws {Error} When a primary key column of such a target is inside an embedded entity, or is not a described, non-nullable scalar
 * @template E - The entity type
 */
function getUnprojectedMetadata<E>(entityMetadata: IApiEntity<E>, column: IApiEntityColumn<E>, metadata: TApiPropertyDescribeProperties, method: EApiRouteType, dtoNameBase: string, relationName: string, wire: { isEager: boolean; isNullable: boolean; isToMany: boolean; properties: TApiPropertyDescribePropertiesBaseProperties }): TApiPropertyDescribeProperties {
	if (!wire.isEager || metadata.type !== EApiPropertyDescribeType.RELATION) {
		return { ...metadata, isNullable: wire.isNullable, properties: wire.properties };
	}

	assertNoEmbeddedPrimaryKey(column, relationName, "make the relation non-eager");

	const keys: ReadonlyArray<string> = ApiRouteResponseReferenceKeys(getTargetPrimaryKeys(column));

	if (keys.length === 1 && keys[0] === DEFAULT_REFERENCE_KEY) {
		return { ...metadata, isNullable: wire.isNullable, properties: wire.properties };
	}

	const description: string = metadata.description?.trim() || String(column.name);

	return {
		description,
		isAutoDtoEnabled: metadata.isAutoDtoEnabled,
		isNullable: wire.isNullable,
		properties: wire.properties,
		...(wire.isToMany ? { isArray: true, minItems: 0 } : { isArray: false }),
		dataType: generateReferenceDto(entityMetadata, column, keys, method, dtoNameBase, relationName, description),
		type: EApiPropertyDescribeType.OBJECT,
	} as TApiPropertyDescribeProperties;
}

/**
 * Tells whether the columns of a unique constraint or index are exactly one property.
 * @param {unknown} columns - Columns as TypeORM records them: a list of property names, or a function of a property map.
 * @param {string} key - Property to match.
 * @returns {boolean} Whether the constraint covers that property alone.
 */
function isSingleColumn(columns: unknown, key: string): boolean {
	const names: unknown = typeof columns === "function" ? (columns as (propertyMap: unknown) => unknown)(new Proxy({}, { get: (_target: object, property: string | symbol): string => String(property) })) : columns;
	let list: Array<unknown> = [];

	if (Array.isArray(names)) {
		list = names;
	} else if (names !== null && typeof names === "object") {
		list = Object.keys(names);
	}

	return list.length === 1 && list[0] === key;
}

/**
 * Returns whether a relation target has a soft-delete column, on its own class or a parent class.
 * @param {TApiEntityReference} [target] - Relation target, which holds only the name for a relation declared by entity name.
 * @returns {boolean} Whether a target row can be soft-deleted.
 */
function isSoftDeletable(target?: TApiEntityReference): boolean {
	const targetHierarchy: Array<Type<unknown>> = getTargetHierarchy(target);

	return getMetadataArgsStorage().columns.some((candidate: TTypeOrmColumnMetadataArguments): boolean => candidate.mode === "deleteDate" && targetHierarchy.includes(candidate.target as Type<unknown>));
}

/**
 * Returns whether TypeORM can return null for a to-one relation.
 * The inverse side of a one-to-one relation has no column and is null when no row points at it. A soft-deleted target is left out of the join, so a target with a soft-delete column gives null even on a non-null relation.
 * The owner side is otherwise nullable unless the relation is `nullable: false` or every join column is backed by a non-null or primary column.
 * @param {Array<Type<unknown>>} hierarchy - Entity class and its parent classes.
 * @param {TTypeOrmRelationMetadataArguments} relation - Relation metadata.
 * @param {TApiEntityReference} [target] - Relation target.
 * @returns {boolean} Whether the relation can be null on the wire.
 */
function isToOneNullable(hierarchy: Array<Type<unknown>>, relation: TTypeOrmRelationMetadataArguments, target?: TApiEntityReference): boolean {
	const storage: TTypeOrmMetadataArgumentsStorage = getMetadataArgsStorage();
	const joinColumns: Array<TTypeOrmMetadataArgumentsStorage["joinColumns"][number]> = storage.joinColumns.filter((joinColumn: TTypeOrmMetadataArgumentsStorage["joinColumns"][number]): boolean => joinColumn.propertyName === relation.propertyName && hierarchy.includes(joinColumn.target as Type<unknown>));

	if ((relation.relationType === "one-to-one" && joinColumns.length === 0) || isSoftDeletable(target)) {
		return true;
	}

	if (relation.options.nullable === false) {
		return false;
	}

	if (joinColumns.length === 0) {
		return true;
	}

	return joinColumns.some(({ name }: TTypeOrmMetadataArgumentsStorage["joinColumns"][number]): boolean => {
		const isBackedByRequiredColumn: boolean = name !== undefined && storage.columns.some((candidate: TTypeOrmColumnMetadataArguments): boolean => hierarchy.includes(candidate.target as Type<unknown>) && (candidate.propertyName === name || candidate.options.name === name) && (candidate.options.primary === true || candidate.options.nullable !== true));

		return !isBackedByRequiredColumn;
	});
}

/**
 * Sets whether a relation property is required in the RESPONSE DTO of one route type, keeping its other route settings.
 * @param {TApiPropertyDescribePropertiesBaseProperties | undefined} properties - Route settings of the property.
 * @param {EApiRouteType} method - Route type of the generated DTO.
 * @param {boolean} isRequired - Whether the route always sends the property.
 * @returns {TApiPropertyDescribePropertiesBaseProperties} Route settings with the response requirement.
 */
function withResponseRequired(properties: TApiPropertyDescribePropertiesBaseProperties | undefined, method: EApiRouteType, isRequired: boolean): TApiPropertyDescribePropertiesBaseProperties {
	const routeProperties: Partial<Record<EApiDtoType, TApiPropertyDescribeDtoProperties>> = properties?.[method as EApiRouteType.GET] ?? {};

	return { ...properties, [method]: { ...routeProperties, [EApiDtoType.RESPONSE]: { ...routeProperties[EApiDtoType.RESPONSE], isRequired } } };
}
