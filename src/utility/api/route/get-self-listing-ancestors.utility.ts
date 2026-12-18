import type { Type } from "@nestjs/common";

import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { GetRegisteredAutoDtoChildren } from "@utility/register-auto-dto-child.utility";

const BUILT_IN_SCHEMA_TYPES: ReadonlySet<unknown> = new Set<unknown>([Array, BigInt, Boolean, Date, Function, Number, Object, String, Symbol]);

/**
 * Finds the parent classes that hold an object property listing their own class, such as a condition group whose conditions hold other groups, of a route type and of every class it reaches.
 * Such a class leaves itself out of its own extra models, so a subclass inherits a list without it and references a component that nothing registers when the parent is documented only through the subclass:
 * as a route's body or response type, or as the type of a property at any depth below it.
 * The walk follows Swagger property types (a class, a lazy `() => Class` type or an array of either), extra models and registered nested DTOs, as Swagger explores them when it builds the document.
 * It visits each reachable class once, so its cost for one route is linear in the classes and properties that route reaches; nothing is cached between routes.
 * @param {unknown} dto - DTO class, or any other route type, which reaches no such parents.
 * @returns {Array<Type<unknown>>} The self-listing parent classes, the nearest parent of the route type first.
 */
export function ApiRouteGetSelfListingAncestors(dto: unknown): Array<Type<unknown>> {
	const ancestors: Array<Type<unknown>> = [];
	const pending: Array<Type<unknown>> = resolveSchemaClasses(dto);
	const visited: Set<Type<unknown>> = new Set<Type<unknown>>();

	// The array iterator also visits the classes pushed while walking.
	for (const current of pending) {
		if (visited.has(current)) {
			continue;
		}

		visited.add(current);

		for (const ancestor of getOwnSelfListingAncestors(current)) {
			if (!ancestors.includes(ancestor)) {
				ancestors.push(ancestor);
			}
		}

		pending.push(...getReachedClasses(current));
	}

	return ancestors;
}

/**
 * Finds the parent classes of one class that list their own class.
 * @param {Type<unknown>} dto - Class whose parents are checked.
 * @returns {Array<Type<unknown>>} The self-listing parent classes, nearest first.
 */
function getOwnSelfListingAncestors(dto: Type<unknown>): Array<Type<unknown>> {
	const ancestors: Array<Type<unknown>> = [];
	let ancestor: unknown = Object.getPrototypeOf(dto);

	while (typeof ancestor === "function" && ancestor !== Function.prototype) {
		const ancestorClass: Type<unknown> = ancestor as Type<unknown>;

		if (GetRegisteredAutoDtoChildren(ancestorClass.prototype as object)?.has(ancestorClass)) {
			ancestors.push(ancestorClass);
		}

		ancestor = Object.getPrototypeOf(ancestorClass);
	}

	return ancestors;
}

/**
 * Lists the classes Swagger documents through one class: the types of its properties, its extra models and its registered nested DTOs.
 * @param {Type<unknown>} dto - Class to read.
 * @returns {Array<Type<unknown>>} The classes the class reaches directly.
 */
function getReachedClasses(dto: Type<unknown>): Array<Type<unknown>> {
	const prototype: object = dto.prototype as object;
	const reached: Array<Type<unknown>> = [];
	const propertyKeys: Array<string> = (Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES_ARRAY, prototype) as Array<string> | undefined) ?? [];

	for (const propertyKey of propertyKeys) {
		const propertyName: string = propertyKey.startsWith(":") ? propertyKey.slice(1) : propertyKey;
		const options: { type?: unknown } | undefined = Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, prototype, propertyName) as { type?: unknown } | undefined;

		reached.push(...resolveSchemaClasses(options?.type));
	}

	const extraModels: Array<unknown> = (Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.EXTRA_MODELS, dto) as Array<unknown> | undefined) ?? [];

	reached.push(...resolveSchemaClasses(extraModels), ...(GetRegisteredAutoDtoChildren(prototype) ?? []));

	return reached;
}

/**
 * Resolves the classes that a Swagger `type` refers to: a class, a lazy `() => Class` function, or an array of either.
 * A function counts as lazy when it has no prototype, as an arrow function, or when it is named `type`, as Swagger decides, which also covers `type: function type() { return Class; }`.
 * A lazy type that cannot resolve yet, as in a circular import still loading, reaches nothing; the schema name check at bootstrap names it.
 * @param {unknown} type - Swagger `type`.
 * @returns {Array<Type<unknown>>} The referred classes, without built-in types.
 */
function resolveSchemaClasses(type: unknown): Array<Type<unknown>> {
	if (Array.isArray(type)) {
		return type.flatMap((item: unknown): Array<Type<unknown>> => resolveSchemaClasses(item));
	}

	if (typeof type !== "function" || BUILT_IN_SCHEMA_TYPES.has(type)) {
		return [];
	}

	// A class always has a prototype; Swagger calls any function named `type` instead of documenting it.
	if ((type as { prototype?: unknown }).prototype && (type as { name?: unknown }).name !== "type") {
		return [type as Type<unknown>];
	}

	try {
		return resolveSchemaClasses((type as () => unknown)());
	} catch {
		return [];
	}
}
