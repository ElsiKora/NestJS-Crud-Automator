import type { IApiEntity, IApiEntityColumn } from "@interface/entity";
import type { Type } from "@nestjs/common";
import type { TApiEntityReference } from "@type/api-entity-reference.type";
import type { TTypeOrmDiscriminatorValueMetadataArguments, TTypeOrmInheritanceMetadataArguments, TTypeOrmMetadataArgumentsStorage } from "@type/utility/typeorm";

import { DatabaseTypeOrmGetChildEntities } from "@utility/database/typeorm/get/child-entities.utility";
import { GenerateEntityInformation } from "@utility/generate-entity-information.utility";
import { IsEntityConstructor } from "@utility/is/entity/constructor.utility";
import { getMetadataArgsStorage } from "typeorm";

/**
 * How the rows of a single table inheritance root name their child entity.
 */
interface ITableInheritanceChildren {
	/** Child entity of each discriminator value. */
	byValue: ReadonlyMap<unknown, Type<unknown>>;
	/** Child entities in TypeORM registration order. */
	children: ReadonlyArray<Type<unknown>>;
	/** Discriminator property of the root. */
	property: string;
}

const DEFAULT_DISCRIMINATOR_PROPERTY: string = "type";
const DEFAULT_REFERENCE_KEY: string = "id";
// Keys of each relation by owning entity, relation and configured key: the rule reads only metadata, which does not change once the entity is declared.
const RELATION_REFERENCE_KEYS: WeakMap<object, Map<string, ReadonlyArray<string>>> = new WeakMap<object, Map<string, ReadonlyArray<string>>>();
// Child entities of each route entity, read when a response is first projected: every child entity is loaded by then, since controller startup requires it.
const TABLE_INHERITANCE_CHILDREN: WeakMap<Type<unknown>, ITableInheritanceChildren | undefined> = new WeakMap<Type<unknown>, ITableInheritanceChildren | undefined>();

/**
 * Applies the reference rule: a relation's reference is its target's primary key.
 * A target whose primary key is the single column `id`, and a target whose primary key is unknown, publish `id`; any other target publishes every primary key column, in declaration order.
 * `reference.key` "id", set or by default, means the primary key; any other key names one column, published alone.
 * @param {ReadonlyArray<string>} primaryKeys - Primary key properties of the relation target, in declaration order.
 * @param {string} [key] - Configured `reference.key`.
 * @returns {ReadonlyArray<string>} Properties the reference publishes.
 */
export function ApiRouteResponseReferenceKeys(primaryKeys: ReadonlyArray<string>, key?: string): ReadonlyArray<string> {
	if (key !== undefined && key !== DEFAULT_REFERENCE_KEY) {
		return [key];
	}

	if (primaryKeys.length === 0 || (primaryKeys.length === 1 && primaryKeys[0] === DEFAULT_REFERENCE_KEY)) {
		return [DEFAULT_REFERENCE_KEY];
	}

	return [...primaryKeys];
}

/**
 * Resolves the properties a route publishes for one relation it includes, by the reference rule of {@link ApiRouteResponseReferenceKeys}, from the declared metadata of the entity that owns the relation in a row and of the relation target.
 * A row of a single table inheritance root is owned by its own entity class, the `@ChildEntity` whose discriminator value it holds, or the root, in that order,
 * so a relation declared only on a child entity publishes the primary key of that child's target, as the child's response DTO describes it.
 * A relation no declared metadata names publishes the configured key, `id` by default.
 * @param {TApiEntityReference | undefined} entity - Entity of the route.
 * @param {string} relationName - Relation property of the route entity or of one of its child entities.
 * @param {string} [key] - Configured `reference.key`.
 * @param {unknown} [row] - Response row that holds the relation, whose class or discriminator value names its child entity.
 * @returns {ReadonlyArray<string>} Properties the reference publishes.
 */
export function ApiRouteResponseRelationReferenceKeys(entity: TApiEntityReference | undefined, relationName: string, key?: string, row?: unknown): ReadonlyArray<string> {
	if (!entity) {
		return ApiRouteResponseReferenceKeys([], key);
	}

	const owner: TApiEntityReference = resolveRelationOwner(entity, relationName, row);
	const cacheKey: string = `${relationName}\u0000${key ?? ""}`;
	const cached: ReadonlyArray<string> | undefined = RELATION_REFERENCE_KEYS.get(owner)?.get(cacheKey);

	if (cached) {
		return cached;
	}

	const keys: ReadonlyArray<string> = Object.freeze(ApiRouteResponseReferenceKeys(getTargetPrimaryKeys(owner, relationName), key));
	const ownerKeys: Map<string, ReadonlyArray<string>> = RELATION_REFERENCE_KEYS.get(owner) ?? new Map<string, ReadonlyArray<string>>();

	ownerKeys.set(cacheKey, keys);
	RELATION_REFERENCE_KEYS.set(owner, ownerKeys);

	return keys;
}

/**
 * Reads how the rows of a single table inheritance root name their child entity: the discriminator property and the child entity of each discriminator value.
 * @param {Type<unknown>} root - Route entity.
 * @returns {ITableInheritanceChildren | undefined} Discriminator property and child entities by value, or nothing for an entity that is not a single table inheritance root with child entities.
 */
function getTableInheritanceChildren(root: Type<unknown>): ITableInheritanceChildren | undefined {
	if (TABLE_INHERITANCE_CHILDREN.has(root)) {
		return TABLE_INHERITANCE_CHILDREN.get(root);
	}

	const storage: TTypeOrmMetadataArgumentsStorage = getMetadataArgsStorage();
	const inheritance: TTypeOrmInheritanceMetadataArguments | undefined = storage.inheritances.find(({ target }: TTypeOrmInheritanceMetadataArguments): boolean => target === root || (IsEntityConstructor(target) && root.prototype instanceof target));
	const children: Array<Type<unknown>> = inheritance?.pattern === "STI" ? DatabaseTypeOrmGetChildEntities(root) : [];

	const plan: ITableInheritanceChildren | undefined =
		children.length > 0
			? {
					byValue: new Map<unknown, Type<unknown>>(children.map((child: Type<unknown>): [unknown, Type<unknown>] => [storage.discriminatorValues.find(({ target }: TTypeOrmDiscriminatorValueMetadataArguments): boolean => target === child)?.value ?? child.name, child])),
					children,
					property: inheritance?.column?.name ?? DEFAULT_DISCRIMINATOR_PROPERTY,
				}
			: undefined;

	TABLE_INHERITANCE_CHILDREN.set(root, plan);

	return plan;
}

/**
 * Reads the primary key properties of a relation's target from declared metadata.
 * @param {TApiEntityReference} entity - Entity that owns the relation.
 * @param {string} relationName - Relation property.
 * @returns {ReadonlyArray<string>} Primary key properties of the target in declaration order, none when the relation or its target is not declared.
 */
function getTargetPrimaryKeys(entity: TApiEntityReference, relationName: string): ReadonlyArray<string> {
	const relationColumn: IApiEntityColumn<unknown> | undefined = readEntity(entity)?.columns.find((column: IApiEntityColumn<unknown>): boolean => String(column.name) === relationName);
	const target: TApiEntityReference | undefined = relationColumn?.relation?.target;

	if (!target) {
		return [];
	}

	return (readEntity(target)?.columns ?? []).filter((column: IApiEntityColumn<unknown>): boolean => column.isPrimary).map((column: IApiEntityColumn<unknown>): string => String(column.name));
}

/**
 * Tells whether declared metadata names a relation on an entity.
 * @param {TApiEntityReference} entity - Entity class.
 * @param {string} relationName - Relation property.
 * @returns {boolean} Whether the entity, or a parent class, declares the relation.
 */
function hasRelation(entity: TApiEntityReference, relationName: string): boolean {
	return readEntity(entity)?.columns.some((column: IApiEntityColumn<unknown>): boolean => String(column.name) === relationName && column.relation !== undefined) ?? false;
}

/**
 * Reads the declared metadata of an entity, or nothing for a class TypeORM does not know as an entity.
 * @param {TApiEntityReference} entity - Entity class.
 * @returns {IApiEntity<unknown> | undefined} Entity information.
 */
function readEntity(entity: TApiEntityReference): IApiEntity<unknown> | undefined {
	try {
		return GenerateEntityInformation<unknown>(entity);
	} catch {
		return undefined;
	}
}

/**
 * Resolves the entity that owns a relation in one response row: the row's own entity class when it extends the route entity, else the child entity of the row's discriminator value,
 * else the route entity when it declares the relation, else the first child entity that declares it.
 * @param {TApiEntityReference} entity - Entity of the route.
 * @param {string} relationName - Relation property.
 * @param {unknown} row - Response row, or nothing.
 * @returns {TApiEntityReference} Entity whose metadata describes the relation in that row.
 */
function resolveRelationOwner(entity: TApiEntityReference, relationName: string, row: unknown): TApiEntityReference {
	if (!IsEntityConstructor(entity)) {
		return entity;
	}

	const rowClass: unknown = row !== null && typeof row === "object" ? row.constructor : undefined;

	if (IsEntityConstructor(rowClass) && rowClass.prototype instanceof entity) {
		return rowClass;
	}

	const inheritance: ITableInheritanceChildren | undefined = getTableInheritanceChildren(entity);

	if (!inheritance) {
		return entity;
	}

	const discriminatorValue: unknown = row !== null && typeof row === "object" ? (row as Record<string, unknown>)[inheritance.property] : undefined;
	const child: Type<unknown> | undefined = inheritance.byValue.get(discriminatorValue);

	if (child) {
		return child;
	}

	if (hasRelation(entity, relationName)) {
		return entity;
	}

	return inheritance.children.find((candidate: Type<unknown>): boolean => hasRelation(candidate, relationName)) ?? entity;
}
