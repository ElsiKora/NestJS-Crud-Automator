import type { ClassConstructor } from "class-transformer";
import type { ValidationError } from "class-validator";

import { SIGNED_BIGINT_TEXT_FAILURE_CONSTANT } from "@constant/signed-bigint-text-failure.constant";
import { UUID_CANONICAL_FAILURE_CONSTANT } from "@constant/uuid-canonical-failure.constant";
import { ApiControllerParametersCreateFailure } from "@utility/api/controller/parameters/create-failure.utility";
import { ClassTransformerGetStorage } from "@utility/class-transformer/get-storage.utility";
import { ClassTransformerResolveItemDto } from "@utility/class-transformer/resolve-item-dto.utility";
import { IsSignedBigIntText } from "@utility/is/signed-bigint-text.utility";
import { getMetadataStorage, IS_UUID, isUUID } from "class-validator";

interface IDtoValueRules {
	bigIntProperties: ReadonlySet<string>;
	propertyNames: ReadonlySet<string>;
	uuidProperties: ReadonlySet<string>;
}

// Rules a DTO class declares, kept because class-validator walks every decorated class of the application to find the inherited ones, and no rule is added once the application serves requests. A value checked before that, in the tick that declares its DTO, keeps the rules known by then.
const VALUE_RULES_BY_DTO: WeakMap<ClassConstructor<unknown>, IDtoValueRules> = new WeakMap<ClassConstructor<unknown>, IDtoValueRules>();

/**
 * Lists each UUID a request value sends in another letter case than lower case, where its DTO validates the property as a UUID, and each value of a
 * written signed 64-bit integer column that is not its canonical decimal text in that range.
 * A database compares an upper-case UUID as the lower-case one, while IAM compares text, so such a value is refused rather than lower-cased.
 * PostgreSQL fails the query on a 64-bit value out of range, and the other databases clamp it, so such a value is refused on every database with or without a host pipe.
 * The value is read as sent, under the name `@Expose({ name })` gives a property on the wire, and nested DTOs follow their `@Type`, a discriminator subtype included.
 * A value that is not a UUID at all is left to `IsUUID`.
 * @param {ClassConstructor<unknown>} dto - DTO class the route validates the value with.
 * @param {unknown} value - Request body or query as sent, or a part of it.
 * @param {string} path - Path of the value in the request, empty for the body or query itself.
 * @returns {Array<ValidationError>} One `uuidNotCanonical` failure per refused UUID and one `isSignedBigIntText` failure per refused 64-bit value, under its path such as `parentId` or `items.0.id`, with no `value` or `target`.
 */
export function ApiRouteGetNonCanonicalUuidFailures(dto: ClassConstructor<unknown>, value: unknown, path: string): Array<ValidationError> {
	const failures: Array<ValidationError> = [];

	collectFailures(dto, value, path, failures, new WeakSet<object>());

	return failures;
}

/**
 * Collects the failure of a sent 64-bit integer value, or of each item of a sent list, that is not its canonical decimal text in the signed 64-bit range.
 * A missing or null value is left to the presence validators of the property.
 * @param {unknown} sent - Property value as sent.
 * @param {string} path - Path of the property.
 * @param {Array<ValidationError>} failures - Failures found so far.
 * @returns {void}
 * @private
 */
function collectBigIntFailures(sent: unknown, path: string, failures: Array<ValidationError>): void {
	if (Array.isArray(sent)) {
		for (const [index, item] of (sent as Array<unknown>).entries()) {
			collectBigIntFailures(item, joinPath(path, String(index)), failures);
		}

		return;
	}

	if (sent !== undefined && sent !== null && !IsSignedBigIntText(sent)) {
		failures.push(ApiControllerParametersCreateFailure(path, SIGNED_BIGINT_TEXT_FAILURE_CONSTANT.NOT_SIGNED_BIGINT_TEXT_CONSTRAINT, `${path} must be a signed 64-bit integer in canonical decimal text`));
	}
}

/**
 * Collects the failures of one value, or of each item of an array, against a DTO class.
 * @param {ClassConstructor<unknown>} dto - DTO class of the value.
 * @param {unknown} value - Value as sent.
 * @param {string} path - Path of the value.
 * @param {Array<ValidationError>} failures - Failures found so far.
 * @param {WeakSet<object>} visited - Objects already walked, since a multipart parser can point a field back at the body.
 * @returns {void}
 * @private
 */
function collectFailures(dto: ClassConstructor<unknown>, value: unknown, path: string, failures: Array<ValidationError>, visited: WeakSet<object>): void {
	if (typeof value !== "object" || value === null || visited.has(value)) {
		return;
	}

	visited.add(value);

	if (Array.isArray(value)) {
		for (const [index, item] of (value as Array<unknown>).entries()) {
			collectFailures(dto, item, joinPath(path, String(index)), failures, visited);
		}

		return;
	}

	const storage: ReturnType<typeof ClassTransformerGetStorage> = ClassTransformerGetStorage(dto.prototype as object, "*");
	const { bigIntProperties, propertyNames, uuidProperties }: IDtoValueRules = readValueRules(dto);

	for (const propertyName of propertyNames) {
		const wireName: string = storage.findExposeMetadata(dto, propertyName)?.options?.name ?? propertyName;

		if (!Object.hasOwn(value, wireName)) {
			continue;
		}

		const sent: unknown = Reflect.get(value, wireName);
		const propertyPath: string = joinPath(path, wireName);

		if (uuidProperties.has(propertyName)) {
			collectUuidFailures(sent, propertyPath, failures);
		}

		if (bigIntProperties.has(propertyName)) {
			collectBigIntFailures(sent, propertyPath, failures);
		}

		const typeMetadata: ReturnType<typeof storage.findTypeMetadata> = storage.findTypeMetadata(dto, propertyName);

		if (!typeMetadata) {
			continue;
		}

		for (const [itemPath, item] of Array.isArray(sent) ? (sent as Array<unknown>).map((entry: unknown, index: number): [string, unknown] => [joinPath(propertyPath, String(index)), entry]) : [[propertyPath, sent] as [string, unknown]]) {
			const itemDto: ClassConstructor<unknown> | undefined = ClassTransformerResolveItemDto(typeMetadata, propertyName, value, item);

			if (itemDto) {
				collectFailures(itemDto, item, itemPath, failures, visited);
			}
		}
	}
}

/**
 * Collects the failure of a sent UUID, or of each item of a sent list, that is not in lower case.
 * @param {unknown} sent - Property value as sent.
 * @param {string} path - Path of the property.
 * @param {Array<ValidationError>} failures - Failures found so far.
 * @returns {void}
 * @private
 */
function collectUuidFailures(sent: unknown, path: string, failures: Array<ValidationError>): void {
	if (Array.isArray(sent)) {
		for (const [index, item] of (sent as Array<unknown>).entries()) {
			collectUuidFailures(typeof item === "string" ? item : undefined, joinPath(path, String(index)), failures);
		}

		return;
	}

	if (typeof sent === "string" && sent !== sent.toLowerCase() && isUUID(sent)) {
		failures.push(ApiControllerParametersCreateFailure(path, UUID_CANONICAL_FAILURE_CONSTANT.NOT_CANONICAL_CONSTRAINT, `${path} must be a lower-case UUID`));
	}
}

/**
 * Appends a segment to a dotted request path.
 * @param {string} path - Path so far, empty at the top.
 * @param {string} segment - Property name or array index.
 * @returns {string} The joined path.
 * @private
 */
function joinPath(path: string, segment: string): string {
	return path ? `${path}.${segment}` : segment;
}

/**
 * Reads which properties of a DTO class carry validation rules, and which of them hold a UUID or a signed 64-bit integer, once per class.
 * @param {ClassConstructor<unknown>} dto - DTO class of the value.
 * @returns {IDtoValueRules} The property names, inherited ones included.
 * @private
 */
function readValueRules(dto: ClassConstructor<unknown>): IDtoValueRules {
	const kept: IDtoValueRules | undefined = VALUE_RULES_BY_DTO.get(dto);

	if (kept) {
		return kept;
	}

	const bigIntProperties: Set<string> = new Set<string>();
	const propertyNames: Set<string> = new Set<string>();
	const uuidProperties: Set<string> = new Set<string>();

	for (const metadata of getMetadataStorage().getTargetValidationMetadatas(dto, "", true, false)) {
		propertyNames.add(metadata.propertyName);

		if (metadata.name === IS_UUID) {
			uuidProperties.add(metadata.propertyName);
		}

		if (metadata.name === SIGNED_BIGINT_TEXT_FAILURE_CONSTANT.NOT_SIGNED_BIGINT_TEXT_CONSTRAINT) {
			bigIntProperties.add(metadata.propertyName);
		}
	}

	const rules: IDtoValueRules = { bigIntProperties, propertyNames, uuidProperties };

	VALUE_RULES_BY_DTO.set(dto, rules);

	return rules;
}
