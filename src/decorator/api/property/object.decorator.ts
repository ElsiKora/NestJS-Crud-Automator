import type { EApiDtoType, EApiRouteType } from "@enum/decorator/api";
import type { Type as NestType } from "@nestjs/common";
import type { ApiPropertyOptions } from "@nestjs/swagger";
import type { TApiEntityReference } from "@type/api-entity-reference.type";
import type { TApiPropertyObjectProperties, TApiPropertyObjectWithDiscriminatorProperties } from "@type/decorator/api/property";
import type { ClassConstructor } from "class-transformer";

import { ClassTransformerFreeFormValue } from "@class/class-transformer-free-form-value.class";
import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { EManualDtoPropertyMetadataDecorator } from "@enum/utility/manual-dto-property-metadata-decorator.enum";
import { applyDecorators } from "@nestjs/common";
import { ApiExtraModels, ApiProperty, ApiResponseProperty, getSchemaPath } from "@nestjs/swagger";
import { ApiDiscriminatorValidateConfig } from "@utility/api/discriminator-validate-config.utility";
import { ApiPropertyGetArrayOptionsErrors } from "@utility/api/property-get-array-options-errors.utility";
import { ApiPropertyGetTargetClassName } from "@utility/api/property-get-target-class-name.utility";
import { ApplyAutoDtoResponseExposure } from "@utility/apply-auto-dto-response-exposure.utility";
import { ApplyAutoExpose } from "@utility/apply-auto-expose.utility";
import { CamelCaseString } from "@utility/camel-case-string.utility";
import { ClassTransformerAutomatorTransform } from "@utility/class-transformer/automator-transform.utility";
import { DtoGenerateContextualManualDto } from "@utility/dto/generate/manual-child.utility";
import { RegisterManualDtoPropertyMetadata } from "@utility/dto/manual/property-metadata/register.utility";
import { DtoProjectOpenRequestObject } from "@utility/dto/project-open-request-object.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { GetAutoDtoContext } from "@utility/get/auto-dto-context.utility";
import { RegisterAutoDtoChild } from "@utility/register-auto-dto-child.utility";
import { WithResolvedPropertyEntity } from "@utility/with-resolved-property-entity.utility";
import { ArrayUniqueItemsValidator } from "@validator/array-unique-items.validator";
import { MustMatchOneOfSchemasValidator } from "@validator/must-match-one-of-schemas.validator";
import { Exclude, TransformationType, Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, ArrayNotEmpty, IsArray, IsObject, Validate, ValidateIf, ValidateNested } from "class-validator";

/**
 * Creates a decorator that applies NestJS Swagger and class-validator/class-transformer decorators
 * for object properties in DTOs.
 *
 * This decorator handles complex object properties with support for:
 * - Single type objects
 * - Polymorphic objects (with discriminator)
 * - Arrays of objects
 * - Response/Request specific decorators
 * - Validation rules
 * - Transformation rules
 * @param {TApiPropertyObjectProperties} options - Configuration options for the object property
 * @returns {PropertyDecorator} A decorator function that can be applied to a class property
 * @see {@link https://elsikora.com/docs/nestjs-crud-automator/api-reference/decorators/api-property/api-property-object | API Reference - ApiPropertyObject}
 * @example
 * ```typescript
 * class UserDto {
 *   @ApiPropertyObject({
 *     entity: { name: 'Address' },
 *     type: AddressDto,
 *     isRequired: true,
 *     shouldValidateNested: true
 *   })
 *   address: AddressDto;
 * }
 * ```
 */
export function ApiPropertyObject(options: TApiPropertyObjectProperties): PropertyDecorator {
	return (target: object, propertyKey: string | symbol): void => {
		WithResolvedPropertyEntity(options.entity, "ApiPropertyObject", (resolvedEntity: TApiEntityReference) => {
			const normalizedOptions: TApiPropertyObjectProperties = resolveContextualObjectOptions(target, propertyKey, { ...options, entity: resolvedEntity });

			RegisterAutoDtoChild(target, normalizedOptions.type);

			if ("isDynamicallyGenerated" in normalizedOptions && normalizedOptions.isDynamicallyGenerated) {
				RegisterAutoDtoChild(target, Object.values(normalizedOptions.generatedDTOs));
			}

			validateOptions(normalizedOptions, target, propertyKey);
			RegisterManualDtoPropertyMetadata(target, propertyKey, {
				apply: ApiPropertyObject(normalizedOptions),
				decorator: EManualDtoPropertyMetadataDecorator.OBJECT,
				properties: normalizedOptions,
			});

			const apiPropertyOptions: ApiPropertyOptions = buildApiPropertyOptions(normalizedOptions);
			const decorators: Array<PropertyDecorator> = buildDecorators(normalizedOptions, apiPropertyOptions);

			applyDecorators(...decorators)(target, propertyKey);
			registerReferencedModels(target, propertyKey, normalizedOptions);
			ApplyAutoDtoResponseExposure(target, propertyKey, normalizedOptions);
		});
	};
}

/**
 * Builds the API property options object from the provided property configuration.
 * Handles different scenarios including single type, multiple types, dynamically generated types, and arrays.
 * @param {TApiPropertyObjectProperties} properties - The property configuration
 * @returns {ApiPropertyOptions} The Swagger API property options object
 * @private
 */
function buildApiPropertyOptions(properties: TApiPropertyObjectProperties): ApiPropertyOptions {
	const apiPropertyOptions: ApiPropertyOptions = {
		description: `${String(properties.entity.name)} ${properties.description ?? ""}`,
		// eslint-disable-next-line @elsikora/typescript/naming-convention
		nullable: !!properties.isNullable,
	};

	if (Array.isArray(properties.type)) {
		// eslint-disable-next-line @elsikora/typescript/no-unsafe-function-type
		apiPropertyOptions.oneOf = properties.type.map((type: Function) => {
			return { $ref: getSchemaPath(type) };
		});

		if (properties.discriminator) {
			apiPropertyOptions.discriminator = {
				// eslint-disable-next-line @elsikora/typescript/no-unsafe-function-type
				mapping: Object.fromEntries(Object.keys(properties.discriminator.mapping).map((key: string) => [key, getSchemaPath(properties.discriminator?.mapping[key] as Function)])),
				propertyName: properties.discriminator.propertyName,
			};
		}

		apiPropertyOptions.type = "object" as never;
	} else if ("isDynamicallyGenerated" in properties && properties.isDynamicallyGenerated) {
		// eslint-disable-next-line @elsikora/typescript/no-unsafe-function-type
		apiPropertyOptions.oneOf = Object.entries(properties.generatedDTOs).map(([_key, value]: [string, Function]) => {
			return { $ref: getSchemaPath(value) };
		});

		if (properties.discriminator) {
			apiPropertyOptions.discriminator = {
				// eslint-disable-next-line @elsikora/typescript/no-unsafe-function-type
				mapping: Object.fromEntries(Object.entries(properties.discriminator.mapping).map(([key, value]: [string, string]) => [key, getSchemaPath(properties.generatedDTOs[value] as Function)])),
				propertyName: properties.discriminator.propertyName,
			};
		}

		apiPropertyOptions.type = "object" as never;
	} else {
		apiPropertyOptions.type = properties.type ?? Object;
	}

	apiPropertyOptions.required = properties.isRequired;

	if (properties.additionalProperties) {
		apiPropertyOptions.additionalProperties = properties.additionalProperties;
	}

	if (properties.isArray) {
		apiPropertyOptions.isArray = true;
		apiPropertyOptions.minItems = properties.minItems;
		apiPropertyOptions.maxItems = properties.maxItems;
		apiPropertyOptions.uniqueItems = properties.isUniqueItems;
		apiPropertyOptions.description = `Array of ${String(properties.entity.name)} ${properties.description ?? ""}`;

		// The forms and the discriminator that selects one describe an item, so they stand under `items`: Swagger moves the forms there, not the discriminator.
		if (apiPropertyOptions.oneOf) {
			const { discriminator, oneOf }: ApiPropertyOptions = apiPropertyOptions;

			apiPropertyOptions.items = { ...(discriminator && { discriminator }), oneOf };
			delete apiPropertyOptions.discriminator;
			delete apiPropertyOptions.oneOf;
		}
	}

	return apiPropertyOptions;
}

/**
 * Builds all the necessary decorators for the property based on the configuration.
 * Combines API property decorators, response decorators, request decorators, transform decorators,
 * and validation decorators.
 * @param {TApiPropertyObjectProperties} properties - The property configuration
 * @param {ApiPropertyOptions} apiPropertyOptions - The Swagger API property options
 * @returns {Array<PropertyDecorator>} An array of decorators to apply to the property
 * @private
 */
function buildDecorators(properties: TApiPropertyObjectProperties, apiPropertyOptions: ApiPropertyOptions): Array<PropertyDecorator> {
	return [ApiProperty(apiPropertyOptions), ...buildResponseDecorators(properties), ...buildRequestDecorators(properties), ...buildTransformDecorators(properties), ...buildObjectValidationDecorators(properties)];
}

/**
 * Builds decorators for validation of nested objects.
 * A free-form value declares no class to validate against, so it gets no nested validation: `ValidateNested` would only hand it to a whitelisting pipe, which removes every key of a plain object.
 * @param {TApiPropertyObjectProperties} properties - The property configuration
 * @returns {Array<PropertyDecorator>} An array of object validation decorators
 * @private
 */
function buildObjectValidationDecorators(properties: TApiPropertyObjectProperties): Array<PropertyDecorator> {
	const decorators: Array<PropertyDecorator> = [];
	const isArray: boolean = properties.isArray ?? false;

	if (properties.isResponse) {
		return decorators;
	}

	if (isFreeFormObjectProperties(properties)) {
		if (isArray) {
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			decorators.push(IsObject({ each: true }));
		}

		return decorators;
	}

	if (properties.shouldValidateNested) {
		// eslint-disable-next-line @elsikora/typescript/naming-convention
		decorators.push(ValidateNested({ each: isArray }));
	}

	return decorators;
}

/**
 * Builds the presence validator for object request properties.
 * @param {TApiPropertyObjectProperties} properties - Property configuration that controls required and nullable semantics.
 * @returns {PropertyDecorator} A class-validator presence decorator.
 */
function buildPresenceDecorator(properties: TApiPropertyObjectProperties): PropertyDecorator {
	if (properties.isRequired && properties.isNullable) {
		return ValidateIf((_object: object, value: unknown): boolean => value !== null);
	}

	if (!properties.isRequired && properties.isNullable) {
		return ValidateIf((_object: object, value: unknown): boolean => value !== undefined && value !== null);
	}

	if (!properties.isRequired) {
		return ValidateIf((_object: object, value: unknown): boolean => value !== undefined);
	}

	return ValidateIf((): boolean => true);
}

/**
 * Builds decorators for request validation including optional status,
 * array validation, and size constraints.
 * @param {TApiPropertyObjectProperties} properties - The property configuration
 * @returns {Array<PropertyDecorator>} An array of request validation decorators
 * @private
 */
function buildRequestDecorators(properties: TApiPropertyObjectProperties): Array<PropertyDecorator> {
	const decorators: Array<PropertyDecorator> = [];

	if (properties.isResponse === false || properties.isResponse === undefined) {
		decorators.push(buildPresenceDecorator(properties));

		if (properties.isArray === true) {
			decorators.push(IsArray(), ArrayMinSize(properties.minItems), ArrayMaxSize(properties.maxItems));

			if (properties.isUniqueItems) {
				decorators.push(Validate(ArrayUniqueItemsValidator));
			}

			if (properties.minItems > 0) {
				decorators.push(ArrayNotEmpty());
			}
		} else {
			decorators.push(IsObject());
		}
	}

	return decorators;
}

/**
 * Builds decorators for response serialization including API response property,
 * expose, and exclude decorators.
 * @param {TApiPropertyObjectProperties} properties - The property configuration
 * @returns {Array<PropertyDecorator>} An array of response serialization decorators
 * @private
 */
function buildResponseDecorators(properties: TApiPropertyObjectProperties): Array<PropertyDecorator> {
	const decorators: Array<PropertyDecorator> = [];

	if (properties.isResponse) {
		decorators.push(ApiResponseProperty());

		if (!("isExpose" in properties) || properties.isExpose === undefined || ("isExpose" in properties && properties.isExpose)) {
			decorators.push(ApplyAutoExpose);
		} else {
			decorators.push(Exclude());
		}
	}

	return decorators;
}

/**
 * Builds decorators for type transformation including handling of discriminator-based
 * polymorphic objects.
 * @param {TApiPropertyObjectProperties} properties - The property configuration
 * @returns {Array<PropertyDecorator>} An array of type transformation decorators
 * @private
 */
function buildTransformDecorators(properties: TApiPropertyObjectProperties): Array<PropertyDecorator> {
	const decorators: Array<PropertyDecorator> = [];

	if (Array.isArray(properties.type) && properties.discriminator && !("isDynamicallyGenerated" in properties && properties.isDynamicallyGenerated)) {
		decorators.push(
			MustMatchOneOfSchemasValidator(
				{
					discriminator: properties.discriminator,
					schemas: properties.type,
				},
				// eslint-disable-next-line @elsikora/typescript/naming-convention
				properties.isArray === true ? { each: true } : undefined,
			),
			Type(() => Object, {
				discriminator: {
					property: properties.discriminator.propertyName,
					subTypes: Object.entries(properties.discriminator.mapping).map(([key, value]: [string, ClassConstructor<unknown>]) => {
						return { name: key, value };
					}),
				},
				// eslint-disable-next-line @elsikora/typescript/naming-convention
				keepDiscriminatorProperty: properties.discriminator.shouldKeepDiscriminatorProperty !== false,
			}),
		);
	} else if ("isDynamicallyGenerated" in properties && properties.isDynamicallyGenerated) {
		decorators.push(
			MustMatchOneOfSchemasValidator(
				{
					discriminator: properties.discriminator,
					schemas: properties.generatedDTOs,
				},
				// eslint-disable-next-line @elsikora/typescript/naming-convention
				properties.isArray === true ? { each: true } : undefined,
			),
			Type(() => Object, {
				discriminator: {
					property: properties.discriminator.propertyName,
					subTypes: Object.entries(properties.discriminator.mapping).map(([key, value]: [string, string]) => {
						return { name: key, value: properties.generatedDTOs[value] as ClassConstructor<unknown> };
					}),
				},
				// eslint-disable-next-line @elsikora/typescript/naming-convention
				keepDiscriminatorProperty: properties.discriminator.shouldKeepDiscriminatorProperty !== false,
			}),
		);
	} else if (isFreeFormObjectProperties(properties)) {
		decorators.push(
			// A declared type keeps class-transformer from building the value through its own `constructor` key, which a stored row may hold.
			Type(() => Object),
			ClassTransformerAutomatorTransform(
				({ key, obj }: { key: string; obj: Record<string, unknown> }) => {
					return obj[key];
				},
				{ toClassOnly: true },
			),
			// `instanceToPlain` walks the value and drops its `constructor` and `__proto__` keys, so it gets a stand-in.
			ClassTransformerAutomatorTransform(({ value }: { value: unknown }): unknown => ClassTransformerFreeFormValue.toPlain(value), { toPlainOnly: true }),
		);
	} else {
		decorators.push(Type(() => properties.type as () => unknown));
	}

	if (properties.isResponse !== true && properties.additionalProperties === true && properties.shouldValidateNested === true) {
		decorators.push(
			ClassTransformerAutomatorTransform(
				({ type, value }: { type: TransformationType; value: unknown }) => {
					return type === TransformationType.PLAIN_TO_CLASS ? DtoProjectOpenRequestObject(value) : value;
				},
				{ toClassOnly: true },
			),
		);
	}

	return decorators;
}

/**
 * Finds a cycle among the extra models Swagger explores from a class.
 * Swagger documents the extra models of a class before the class itself and keeps no record of the classes it is exploring, so a cycle among them overflows the stack in `SwaggerModule.createDocument`.
 * @param {NestType<unknown>} start - Class to explore from.
 * @returns {Array<NestType<unknown>> | undefined} The classes along the cycle, the first one repeated at the end, or `undefined` without a cycle.
 */
function findExtraModelCycle(start: NestType<unknown>): Array<NestType<unknown>> | undefined {
	const path: Array<NestType<unknown>> = [];
	const finished: Set<NestType<unknown>> = new Set<NestType<unknown>>();

	const visit = (model: NestType<unknown>): Array<NestType<unknown>> | undefined => {
		const pathIndex: number = path.indexOf(model);

		if (pathIndex !== -1) {
			return [...path.slice(pathIndex), model];
		}

		if (finished.has(model)) {
			return undefined;
		}

		path.push(model);
		const extraModels: Array<unknown> = (Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.EXTRA_MODELS, model) as Array<unknown> | undefined) ?? [];

		for (const extraModel of extraModels) {
			// A lazy extra model resolves only when the document is built, so it is not followed.
			if (typeof extraModel === "function" && extraModel.name !== "type") {
				const cycle: Array<NestType<unknown>> | undefined = visit(extraModel as NestType<unknown>);

				if (cycle) {
					return cycle;
				}
			}
		}

		path.pop();
		finished.add(model);

		return undefined;
	};

	return visit(start);
}

/**
 * Describes the refusal of a cycle among extra models, naming each class that reads the list of a parent class instead of its own.
 * @param {string} propertyName - Class and property that closed the cycle, as `'Dto.property'`.
 * @param {Array<NestType<unknown>>} cycle - The classes along the cycle, the first one repeated at the end.
 * @returns {string} The error message.
 */
function formatExtraModelCycleError(propertyName: string, cycle: Array<NestType<unknown>>): string {
	let isInherited: boolean = false;

	const steps: Array<string> = cycle.map((model: NestType<unknown>, index: number): string => {
		const listOwner: NestType<unknown> = getExtraModelListOwner(model);

		if (index === cycle.length - 1 || listOwner === model) {
			return model.name;
		}

		isInherited = true;

		return `${model.name}, which inherits the list of ${listOwner.name}`;
	});

	const path: string = steps.join(" -> ");

	if (isInherited) {
		return `ApiPropertyObject error: Property ${propertyName} lists a subclass that inherits the list of its parent and so lists itself (${path}). Swagger documents the classes a polymorphic property lists before the class that holds it, and a subclass without extra models of its own reads its parent's, so it cannot document a class that lists its own subclass. Reach the subclass through a property with a single class as 'type'`;
	}

	return `ApiPropertyObject error: Property ${propertyName} lists classes that list it back through their own polymorphic properties (${path}). Swagger documents the classes a polymorphic property lists before the class that holds it, so it cannot document classes that list each other. A class may list itself; between two classes, let one of them reach the other through a property with a single class as 'type'`;
}

/**
 * Finds the class whose own extra models Swagger reads for a class: the class itself, or the nearest parent class with extra models when the class has none of its own.
 * @param {NestType<unknown>} model - Class Swagger explores.
 * @returns {NestType<unknown>} The class that owns the list.
 */
function getExtraModelListOwner(model: NestType<unknown>): NestType<unknown> {
	let owner: unknown = model;

	while (typeof owner === "function" && owner !== Function.prototype) {
		if (Reflect.getOwnMetadata(SWAGGER_METADATA_CONSTANT.EXTRA_MODELS, owner) !== undefined) {
			return owner as NestType<unknown>;
		}

		owner = Object.getPrototypeOf(owner);
	}

	return model;
}

/**
 * Checks whether object property options use explicit class-based discriminator variants.
 * @param {TApiPropertyObjectProperties} properties - Object property options.
 * @returns {boolean} Whether properties contain class-based discriminator variants.
 */
function isApiPropertyObjectWithDiscriminatorProperties(properties: TApiPropertyObjectProperties): properties is TApiPropertyObjectWithDiscriminatorProperties {
	return Array.isArray(properties.type) && "discriminator" in properties && Boolean(properties.discriminator) && !("isDynamicallyGenerated" in properties && properties.isDynamicallyGenerated);
}

/**
 * Checks whether an object property declares no class for its value, with `type: Object` or no `type` at all.
 * @param {TApiPropertyObjectProperties} properties - Object property options.
 * @returns {boolean} Whether the value is a free-form object.
 */
function isFreeFormObjectProperties(properties: TApiPropertyObjectProperties): boolean {
	return properties.type === Object || properties.type === undefined;
}

/**
 * Registers the classes that `oneOf` points at as extra models of the DTO that holds the property,
 * because only a `$ref` leads to them and Swagger does not find a component through a `$ref`.
 * The DTO itself is left out: Swagger documents it already, and a DTO that lists itself, such as a condition group whose conditions hold other groups, documents as a reference to its own component.
 * @param {object} target - Prototype of the DTO that holds the property.
 * @param {string | symbol} propertyKey - Decorated property key, named in the error.
 * @param {TApiPropertyObjectProperties} properties - The property configuration.
 * @returns {void}
 * @throws {Error} When the classes the property lists reach the DTO back through their own polymorphic properties, which Swagger cannot document.
 */
function registerReferencedModels(target: object, propertyKey: string | symbol, properties: TApiPropertyObjectProperties): void {
	let models: Array<NestType<unknown>> = [];

	if (Array.isArray(properties.type)) {
		models = properties.type as Array<NestType<unknown>>;
	} else if ("isDynamicallyGenerated" in properties && properties.isDynamicallyGenerated) {
		// eslint-disable-next-line @elsikora/typescript/no-unsafe-function-type
		models = Object.values(properties.generatedDTOs).map((model: Function): NestType<unknown> => model as NestType<unknown>);
	}

	const holder: NestType<unknown> = target.constructor as NestType<unknown>;
	const referencedModels: Array<NestType<unknown>> = models.filter((model: NestType<unknown>): boolean => model !== holder);

	if (referencedModels.length === 0) {
		return;
	}

	ApiExtraModels(...referencedModels)(holder);

	const cycle: Array<NestType<unknown>> | undefined = findExtraModelCycle(holder);

	if (cycle) {
		throw ErrorException(formatExtraModelCycleError(`'${ApiPropertyGetTargetClassName(target)}.${String(propertyKey)}'`, cycle));
	}
}

/**
 * Replaces manual nested DTO references with context-specific generated wrappers when the property
 * is applied inside an auto-generated DTO scope.
 * @param {object} target - Decorated DTO prototype.
 * @param {string | symbol} propertyKey - Decorated property key.
 * @param {TApiPropertyObjectProperties} properties - Normalized object property options.
 * @returns {TApiPropertyObjectProperties} Contextualized object property options.
 */
function resolveContextualObjectOptions(target: object, propertyKey: string | symbol, properties: TApiPropertyObjectProperties): TApiPropertyObjectProperties {
	const context: { dtoType: EApiDtoType; method: EApiRouteType } | undefined = GetAutoDtoContext(target);
	const parentDtoName: string | undefined = (target as { constructor?: { name?: string } }).constructor?.name;

	if (!context || !parentDtoName || ("isDynamicallyGenerated" in properties && properties.isDynamicallyGenerated)) {
		return properties;
	}

	if (Array.isArray(properties.type)) {
		const resolvedTypes: Array<NestType<unknown>> = (properties.type as Array<NestType<unknown>>).map((type: NestType<unknown>): NestType<unknown> => {
			const variantName: string | undefined = properties.discriminator ? Object.entries(properties.discriminator.mapping).find(([, value]: [string, ClassConstructor<unknown>]) => value === type)?.[0] : undefined;

			return resolveContextualObjectType(type, context.method, context.dtoType, parentDtoName, propertyKey, variantName);
		});

		if (!properties.discriminator) {
			return {
				...properties,
				type: resolvedTypes,
			} as TApiPropertyObjectProperties;
		}

		const resolvedMapping: Record<string, ClassConstructor<unknown>> = Object.fromEntries(
			Object.entries(properties.discriminator.mapping).map(([key, value]: [string, ClassConstructor<unknown>]) => {
				return [key, resolveContextualObjectType(value, context.method, context.dtoType, parentDtoName, propertyKey, key)];
			}),
		);

		return {
			...properties,
			discriminator: {
				...properties.discriminator,
				mapping: resolvedMapping,
			},
			type: resolvedTypes,
		};
	}

	const resolvedType: NestType<unknown> | undefined = properties.type ? resolveContextualObjectType(properties.type as NestType<unknown>, context.method, context.dtoType, parentDtoName, propertyKey) : properties.type;

	return {
		...properties,
		type: resolvedType,
	} as TApiPropertyObjectProperties;
}

/**
 * Generates a contextual wrapper for a nested manual DTO type when possible.
 * @param {Type<unknown>} type - Original nested DTO type.
 * @param {string} method - Auto DTO route method.
 * @param {string} dtoType - Auto DTO type.
 * @param {string} parentDtoName - Parent generated DTO class name.
 * @param {string | symbol} propertyKey - Current property key.
 * @param {string} [variantName] - Optional discriminator variant suffix.
 * @returns {Type<unknown>} Contextualized nested DTO type.
 */
function resolveContextualObjectType(type: NestType<unknown>, method: EApiRouteType, dtoType: EApiDtoType, parentDtoName: string, propertyKey: string | symbol, variantName?: string): NestType<unknown> {
	if (type === (Object as unknown as NestType<unknown>)) {
		return type;
	}

	const propertyPathSegment: string = variantName ? `${String(propertyKey)}${CamelCaseString(variantName)}` : String(propertyKey);

	return DtoGenerateContextualManualDto(type, method, dtoType, parentDtoName, propertyPathSegment);
}

/**
 * Validates the configuration options for the API property object.
 * Throws an error if the configuration is invalid.
 * @param {TApiPropertyObjectProperties} properties - The property configuration to validate
 * @param {object} target - Decorated DTO prototype, or the class of a static property, named in the error.
 * @param {string | symbol} propertyKey - Decorated property key, named in the error.
 * @returns {void}
 * @throws {Error} If the configuration is invalid
 * @private
 */
function validateOptions(properties: TApiPropertyObjectProperties, target: object, propertyKey: string | symbol): void {
	const errors: Array<string> = [];

	const propertyName: string = `'${ApiPropertyGetTargetClassName(target)}.${String(propertyKey)}'`;
	const isFreeForm: boolean = isFreeFormObjectProperties(properties);

	if (properties.isArray && !properties.shouldValidateNested && !properties.isResponse && !isFreeForm) {
		errors.push("Array property must be 'shouldValidateNested'");
	}

	if (isFreeForm && properties.shouldValidateNested === true) {
		errors.push(`Property ${propertyName} cannot set 'shouldValidateNested' to true: 'type: Object' or an undefined 'type' declares no class to validate against. Remove the option, or pass a class as 'type'`);
	}

	if (Array.isArray(properties.type) && (properties.type as Array<unknown>).includes(Object)) {
		errors.push(`Property ${propertyName} cannot list Object in 'type': it declares no class, so every request would fail. Use 'type: Object' for a free-form value, or list the classes of a polymorphic value`);
	}

	// class-transformer deletes the property before validation, and neither MustMatchOneOfSchemasValidator nor the variant DTO could read it.
	if (properties.discriminator?.shouldKeepDiscriminatorProperty === false && properties.isResponse !== true) {
		errors.push(`Request property '${ApiPropertyGetTargetClassName(target)}.${String(propertyKey)}' cannot set 'discriminator.shouldKeepDiscriminatorProperty' to false: a removed discriminator cannot be validated. Leave the option out. A manual DTO property that is only returned sets 'isResponse: true'; a generated write body that should not carry it sets 'properties[route][BODY].isEnabled: false'`);
	}

	errors.push(...ApiPropertyGetArrayOptionsErrors(properties, target, propertyKey));

	if (errors.length > 0) {
		throw ErrorException(`ApiPropertyObject error: ${errors.join("\n")}`);
	}

	if (isApiPropertyObjectWithDiscriminatorProperties(properties)) {
		ApiDiscriminatorValidateConfig({
			context: "ApiPropertyObject",
			discriminator: properties.discriminator,
			shouldRequireDeclaredDiscriminatorProperty: true,
			variants: properties.type as Array<NestType<unknown>>,
		});
	}

	if ("isDynamicallyGenerated" in properties && properties.isDynamicallyGenerated) {
		const discriminatorMapping: Record<string, ClassConstructor<unknown>> = Object.fromEntries(
			Object.entries(properties.discriminator.mapping).map(([key, value]: [string, string]): [string, ClassConstructor<unknown>] => {
				return [key, properties.generatedDTOs[value] as ClassConstructor<unknown>];
			}),
		);

		ApiDiscriminatorValidateConfig({
			context: "ApiPropertyObject",
			discriminator: {
				...properties.discriminator,
				mapping: discriminatorMapping,
			},
			shouldRequireDeclaredDiscriminatorProperty: true,
			variants: Object.values(properties.generatedDTOs),
		});
	}
}
