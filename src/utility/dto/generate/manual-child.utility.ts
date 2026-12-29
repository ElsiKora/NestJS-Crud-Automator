import type { EApiDtoType, EApiRouteType } from "@enum/decorator/api";
import type { Type } from "@nestjs/common";
import type { TManualDtoPropertyMetadata } from "@type/utility/dto/manual-property-metadata.type";

import { CONTEXTUAL_MANUAL_DTO_CONSTANT } from "@constant/dto/contextual-manual.constant";
import { ClassTransformerCopyExposure } from "@utility/class-transformer/copy-exposure.utility";
import { ClassTransformerCopyTransforms } from "@utility/class-transformer/copy-transforms.utility";
import { DtoAutoContextPop } from "@utility/dto/auto/context/pop.utility";
import { DtoAutoContextPush } from "@utility/dto/auto/context/push.utility";
import { GetManualDtoPropertyMetadata } from "@utility/dto/manual/property-metadata/get.utility";
import { DtoSchemaNameGetSegment } from "@utility/dto/schema-name/get-segment.utility";
import { DtoSchemaNameStripSuffix } from "@utility/dto/schema-name/strip-suffix.utility";
import { DtoSetGeneratedName } from "@utility/dto/set-generated-name.utility";

const contextualManualDtoCache: WeakMap<Type<unknown>, Map<string, Type<unknown>>> = new WeakMap<Type<unknown>, Map<string, Type<unknown>>>();

// Wrappers whose properties are being replayed, by source DTO and auto DTO context: a source DTO that lists itself, directly or through another DTO, reuses its wrapper instead of nesting a new one at every level.
const contextualManualDtoInProgress: Map<Type<unknown>, Map<string, Type<unknown>>> = new Map<Type<unknown>, Map<string, Type<unknown>>>();

/**
 * Generates a path-aware DTO wrapper for a nested manual DTO inside an auto-generated CRUD DTO.
 * The wrapper replays all original `ApiProperty*` decorators and copies every `@Expose`, `@Exclude`, `@Transform` and the `@Type` of a property it does not replay, so Swagger, validation, and
 * class-transformer semantics remain intact while the schema name becomes context-specific.
 * @param {Type<unknown>} sourceDto - Source manual DTO class.
 * @param {EApiRouteType} method - Current auto DTO route method.
 * @param {EApiDtoType} dtoType - Current auto DTO type.
 * @param {string} parentDtoName - Parent generated DTO class name.
 * @param {string} propertyPathSegment - Current nested path segment to append.
 * @returns {Type<unknown>} Context-specific wrapper or the original class when replay metadata is unavailable. A source DTO met again while its wrapper replays its properties returns that wrapper, so a recursive DTO documents as a reference to its own wrapper.
 */
export function DtoGenerateContextualManualDto(sourceDto: Type<unknown>, method: EApiRouteType, dtoType: EApiDtoType, parentDtoName: string, propertyPathSegment: string): Type<unknown> {
	const sourceName: string = sourceDto.name;

	const isUsedAsIs: boolean = sourceDto === Object || IsContextualManualDto(sourceDto);

	if (isUsedAsIs) {
		return sourceDto;
	}

	const sourcePrototype: object = (sourceDto as unknown as { prototype: object }).prototype;
	const propertyMetadata: Map<string | symbol, TManualDtoPropertyMetadata> = GetManualDtoPropertyMetadata(sourcePrototype);

	if (propertyMetadata.size === 0) {
		return sourceDto;
	}

	const contextKey: string = `${method}:${dtoType}`;
	const inProgress: Type<unknown> | undefined = contextualManualDtoInProgress.get(sourceDto)?.get(contextKey);

	if (inProgress) {
		return inProgress;
	}

	const className: string = `${DtoSchemaNameStripSuffix(parentDtoName)}${DtoSchemaNameGetSegment(propertyPathSegment, parentDtoName)}DTO`;

	// A generated relation DTO is already named for this route and property, so it needs no contextual copy.
	if (sourceName === className) {
		return sourceDto;
	}

	const cached: Type<unknown> | undefined = contextualManualDtoCache.get(sourceDto)?.get(className);

	if (cached) {
		return cached;
	}

	class GeneratedDTO {
		constructor() {
			for (const propertyKey of propertyMetadata.keys()) {
				Object.defineProperty(this, propertyKey, {
					// eslint-disable-next-line @elsikora/typescript/naming-convention
					configurable: true,
					// eslint-disable-next-line @elsikora/typescript/naming-convention
					enumerable: true,
					value: undefined,
					// eslint-disable-next-line @elsikora/typescript/naming-convention
					writable: true,
				});
			}
		}
	}

	DtoSetGeneratedName(GeneratedDTO, className, `property ${propertyPathSegment} in ${parentDtoName}`);

	Reflect.defineMetadata?.(
		CONTEXTUAL_MANUAL_DTO_CONSTANT.METADATA_KEY,
		{
			dtoType,
			method,
			source: sourceDto,
		},
		GeneratedDTO,
	);

	let dtoCache: Map<string, Type<unknown>> | undefined = contextualManualDtoCache.get(sourceDto);

	if (!dtoCache) {
		dtoCache = new Map<string, Type<unknown>>();
		contextualManualDtoCache.set(sourceDto, dtoCache);
	}

	dtoCache.set(className, GeneratedDTO);
	DtoAutoContextPush(GeneratedDTO.prototype, method, dtoType);

	ClassTransformerCopyExposure(sourceDto, GeneratedDTO);

	let sourceInProgress: Map<string, Type<unknown>> | undefined = contextualManualDtoInProgress.get(sourceDto);

	if (!sourceInProgress) {
		sourceInProgress = new Map<string, Type<unknown>>();
		contextualManualDtoInProgress.set(sourceDto, sourceInProgress);
	}

	sourceInProgress.set(contextKey, GeneratedDTO);

	try {
		for (const [propertyKey, metadata] of propertyMetadata.entries()) {
			metadata.apply(GeneratedDTO.prototype, propertyKey);
		}
	} finally {
		DtoAutoContextPop(GeneratedDTO.prototype);
		sourceInProgress.delete(contextKey);

		if (sourceInProgress.size === 0) {
			contextualManualDtoInProgress.delete(sourceDto);
		}
	}

	ClassTransformerCopyTransforms(sourceDto, GeneratedDTO, new Set<string | symbol>(propertyMetadata.keys()));

	return GeneratedDTO;
}

/**
 * Returns whether a class was materialized as a context-specific wrapper around a manual DTO.
 * @param {unknown} value - Constructor candidate.
 * @returns {boolean} Whether the candidate is a generated contextual manual DTO.
 */
export function IsContextualManualDto(value: unknown): value is Type<unknown> {
	return typeof value === "function" && Boolean(Reflect.getMetadata?.(CONTEXTUAL_MANUAL_DTO_CONSTANT.METADATA_KEY, value));
}
