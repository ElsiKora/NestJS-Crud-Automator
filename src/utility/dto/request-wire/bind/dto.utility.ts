import type { TransformFnParams } from "class-transformer";
import type { TClassTransformerTransformMetadata } from "class-transformer/cjs/storage.js";

import { AUTOMATOR_TRANSFORM_DTO_CONSTANT } from "@constant/dto/automator-transform.constant";
import { REQUEST_WIRE_DTO_CONSTANT } from "@constant/dto/request-wire.constant";
import { EApiDtoType } from "@enum/decorator/api";
import { ClassTransformerGetStorage } from "@utility/class-transformer/get-storage.utility";
import { ErrorException } from "@utility/error/exception.utility";

type TDtoClass = new (...arguments_: Array<never>) => unknown;
type TParser = (parameters: TransformFnParams) => unknown;
type TStorage = ReturnType<typeof ClassTransformerGetStorage>;

const PLAIN_TYPES: ReadonlySet<unknown> = new Set<unknown>([Array, Boolean, Date, Number, Object, String]);
// Where each class with text readings was first bound, for the error that names both places.
const JSON_ORIGINS: WeakMap<object, string> = new WeakMap<object, string>();
const TEXT_ORIGINS: WeakMap<object, string> = new WeakMap<object, string>();
// The text reading of each property of a class bound to a query or a path, and the storages that apply them.
const TEXT_PARSERS: WeakMap<object, ReadonlyMap<string, TParser>> = new WeakMap<object, ReadonlyMap<string, TParser>>();
const TEXT_STORAGES: WeakSet<object> = new WeakSet<object>();

/**
 * Binds a request DTO class to the part of the request a route reads it from, which decides whether its `ApiPropertyNumber` and `ApiPropertyBoolean` properties convert text and whether its `@ApiProperty*` lists take a lone value.
 * A query or a path is text, so each such property of the class, inherited ones included, reads text in place of JSON, and so does each DTO class nested in it through `@Type`.
 * The binding holds for the class itself: its parent, its subclasses and the types mapped from it, such as `PickType`, read JSON until a route binds them too. A JSON body converts nothing; the class and its nested classes are only recorded, so that one class is never read from both.
 * A property of a generated DTO already follows its DTO type, and a class without such properties is not recorded. Binding a class again to the same part changes nothing.
 * @param {unknown} dto - DTO class; anything else, such as `Object` or `String`, is ignored.
 * @param {EApiDtoType} dtoType - Part of the request: `BODY`, `QUERY` or `PARAMETERS`.
 * @param {string} origin - Where the class is read, such as `the query of route list in controller ItemController`, for the error.
 * @returns {void}
 * @throws {Error} When the class or a nested class holds such a property and is read both from a JSON body and from a query or a path.
 */
export function DtoRequestWireBindDto(dto: unknown, dtoType: EApiDtoType, origin: string): void {
	if (!isDtoClass(dto)) {
		return;
	}

	const storage: TStorage = ClassTransformerGetStorage(dto.prototype as object, "*");

	if (dtoType === EApiDtoType.BODY) {
		bindJson(storage, dto, origin, new Set<object>());
	} else if (dtoType === EApiDtoType.QUERY || dtoType === EApiDtoType.PARAMETERS) {
		applyTextParsers(storage);
		bindText(storage, dto, origin, new Set<object>());
	}
}

/**
 * Makes class-transformer read text in the classes bound to a query or a path: each lookup of the transforms of such a class answers the text reading of a property where its JSON reading stands.
 * The reading keeps its place among the transforms of the property, so a `@Transform` of the application runs before or after it as declared, and nothing is written to the class, so no subclass or mapped type inherits it.
 * @param {TStorage} storage - class-transformer metadata storage.
 * @returns {void}
 * @private
 */
function applyTextParsers(storage: TStorage): void {
	if (TEXT_STORAGES.has(storage)) {
		return;
	}

	TEXT_STORAGES.add(storage);

	const findTransformMetadatas: TStorage["findTransformMetadatas"] = storage.findTransformMetadatas.bind(storage);

	storage.findTransformMetadatas = (target: object, propertyName: string, transformationType: number): Array<TClassTransformerTransformMetadata> => {
		const metadatas: Array<TClassTransformerTransformMetadata> = findTransformMetadatas(target, propertyName, transformationType);
		const parser: TParser | undefined = TEXT_PARSERS.get(target)?.get(propertyName);

		return parser === undefined ? metadatas : metadatas.map((metadata: TClassTransformerTransformMetadata): TClassTransformerTransformMetadata => (Reflect.getMetadata(REQUEST_WIRE_DTO_CONSTANT.TEXT_PARSER_METADATA_KEY, metadata.transformFn) === parser ? { ...metadata, transformFn: parser as TClassTransformerTransformMetadata["transformFn"] } : metadata));
	};
}

/**
 * Records a class read from a JSON body, with its nested classes.
 * @param {TStorage} storage - class-transformer metadata storage.
 * @param {TDtoClass} dto - DTO class.
 * @param {string} origin - Where the class is read.
 * @param {Set<object>} visited - Classes already walked.
 * @returns {void}
 * @throws {Error} When a query or a path reads one of them.
 * @private
 */
function bindJson(storage: TStorage, dto: TDtoClass, origin: string, visited: Set<object>): void {
	if (visited.has(dto)) {
		return;
	}

	visited.add(dto);

	const textOrigin: string | undefined = TEXT_ORIGINS.get(dto);

	if (textOrigin !== undefined) {
		throw createConflict(dto, textOrigin, origin);
	}

	if (!JSON_ORIGINS.has(dto) && collectParsers(storage, dto).size > 0) {
		JSON_ORIGINS.set(dto, origin);
	}

	for (const nested of collectNestedClasses(storage, dto)) {
		bindJson(storage, nested, origin, visited);
	}
}

/**
 * Gives a class read from a query or a path, and its nested classes, the text reading of each property.
 * @param {TStorage} storage - class-transformer metadata storage.
 * @param {TDtoClass} dto - DTO class.
 * @param {string} origin - Where the class is read.
 * @param {Set<object>} visited - Classes already walked.
 * @returns {void}
 * @throws {Error} When a JSON body reads one of them.
 * @private
 */
function bindText(storage: TStorage, dto: TDtoClass, origin: string, visited: Set<object>): void {
	if (visited.has(dto)) {
		return;
	}

	visited.add(dto);

	const parsers: ReadonlyMap<string, TParser> = collectParsers(storage, dto);

	if (parsers.size > 0) {
		const jsonOrigin: string | undefined = JSON_ORIGINS.get(dto);

		if (jsonOrigin !== undefined) {
			throw createConflict(dto, origin, jsonOrigin);
		}

		TEXT_PARSERS.set(dto, parsers);

		if (!TEXT_ORIGINS.has(dto)) {
			TEXT_ORIGINS.set(dto, origin);
		}
	}

	for (const nested of collectNestedClasses(storage, dto)) {
		bindText(storage, nested, origin, visited);
	}
}

/**
 * Lists the DTO classes a class nests through `@Type`, each discriminator subtype included.
 * @param {TStorage} storage - class-transformer metadata storage.
 * @param {TDtoClass} dto - DTO class.
 * @returns {Array<TDtoClass>} The nested classes.
 * @private
 */
function collectNestedClasses(storage: TStorage, dto: TDtoClass): Array<TDtoClass> {
	const propertyNames: Set<string> = new Set<string>([dto, ...storage.getAncestors(dto)].flatMap((current: object): Array<string> => [...(storage._typeMetadatas.get(current)?.keys() ?? [])]));
	const nested: Array<TDtoClass> = [];

	for (const propertyName of propertyNames) {
		const metadata: ReturnType<TStorage["findTypeMetadata"]> = storage.findTypeMetadata(dto, propertyName);

		if (!metadata) {
			continue;
		}

		const candidates: Array<unknown> = metadata.options.discriminator ? metadata.options.discriminator.subTypes.map(({ value }: { value: unknown }): unknown => value) : [readType(metadata, propertyName)];

		for (const candidate of candidates) {
			if (isDtoClass(candidate)) {
				nested.push(candidate);
			}
		}
	}

	return nested;
}

/**
 * Lists the text reading of each property a class reads, from the nearest class that declares an Automator transform for it.
 * A property is left out when that class reads its text already, or when an Automator decorator that reads text and JSON alike, such as that of a single string, redeclares it.
 * @param {TStorage} storage - class-transformer metadata storage.
 * @param {object} dto - DTO class.
 * @returns {Map<string, TParser>} The text reading of each property that reads JSON otherwise.
 * @private
 */
function collectParsers(storage: TStorage, dto: object): Map<string, TParser> {
	const classes: Array<object> = [dto, ...storage.getAncestors(dto)];
	const propertyNames: Set<string> = new Set<string>(classes.flatMap((current: object): Array<string> => [...(storage._transformMetadatas.get(current)?.keys() ?? [])]));
	const parsers: Map<string, TParser> = new Map<string, TParser>();

	for (const propertyName of propertyNames) {
		for (const current of classes) {
			const automatorTransforms: Array<TParser> = (storage._transformMetadatas.get(current)?.get(propertyName) ?? []).map((metadata: TClassTransformerTransformMetadata): TParser => metadata.transformFn).filter((transform: TParser): boolean => Reflect.getMetadata(AUTOMATOR_TRANSFORM_DTO_CONSTANT.METADATA_KEY, transform) === true);

			if (automatorTransforms.length === 0) {
				continue;
			}

			const parser: TParser | undefined = automatorTransforms.map((transform: TParser): TParser | undefined => Reflect.getMetadata(REQUEST_WIRE_DTO_CONSTANT.TEXT_PARSER_METADATA_KEY, transform) as TParser | undefined).find((candidate: TParser | undefined): boolean => candidate !== undefined);

			if (parser !== undefined) {
				parsers.set(propertyName, parser);
			}

			break;
		}
	}

	return parsers;
}

/**
 * Builds the error for a class that one route reads from text and another from a JSON body.
 * @param {object} dto - The class.
 * @param {string} textOrigin - Where a query or a path reads it.
 * @param {string} jsonOrigin - Where a JSON body reads it.
 * @returns {Error} The startup error.
 * @private
 */
function createConflict(dto: object, textOrigin: string, jsonOrigin: string): Error {
	return ErrorException(`DTO ${String((dto as { name?: string }).name)} is read from text in ${textOrigin} and from a JSON body in ${jsonOrigin}. Its number and boolean properties convert text, and its list properties take a lone value, only in a query or a path; a JSON body must send JSON numbers, booleans and lists, so one class cannot serve both: declare a separate DTO for each`);
}

/**
 * Tells whether a value is a DTO class rather than a built-in type.
 * @param {unknown} value - Candidate.
 * @returns {boolean} Whether it is a class to walk.
 * @private
 */
function isDtoClass(value: unknown): value is TDtoClass {
	return typeof value === "function" && !PLAIN_TYPES.has(value) && typeof (value as { prototype?: unknown }).prototype === "object";
}

/**
 * Reads the class a `@Type` names, or nothing when its function cannot run yet.
 * @param {NonNullable<ReturnType<TStorage["findTypeMetadata"]>>} metadata - The `@Type` metadata.
 * @param {string} propertyName - Property key.
 * @returns {unknown} The type.
 * @private
 */
function readType(metadata: NonNullable<ReturnType<TStorage["findTypeMetadata"]>>, propertyName: string): unknown {
	try {
		return metadata.typeFunction({ newObject: {}, object: {}, property: propertyName });
	} catch {
		return undefined;
	}
}
