import type { Type } from "@nestjs/common";
import type { TApiRouteDiscriminatedDtoProperties } from "@type/decorator/api/route";
import type { ClassConstructor } from "class-transformer";
import type { ValidationError } from "class-validator";

import { ApiRequestValidationException } from "@class/api/request-validation-exception.class";
import { BadRequestException } from "@nestjs/common";
import { ApiRouteCreateDiscriminatedDtoValidationFailure } from "@utility/api/route/discriminator/create-validation-failure.utility";
import { ApiRoutePrepareDiscriminatedDtoPayload } from "@utility/api/route/discriminator/prepare-payload.utility";
import { ApiRouteResolveDiscriminatedDto } from "@utility/api/route/discriminator/resolve-dto.utility";
import { ApiRouteValidateDiscriminatedDtoProperties } from "@utility/api/route/discriminator/validate-dto-properties.utility";
import { ApiRouteGetNonCanonicalUuidFailures } from "@utility/api/route/get-non-canonical-uuid-failures.utility";
import { ApiRouteValidationFlattenErrors } from "@utility/api/route/validation-flatten-errors.utility";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";

/**
 * Validates a payload against a discriminated body config and returns the instance of the variant it selects, exactly as an `@ApiRouteCustom` route validates its discriminated request body.
 * The route runs this function itself, so a payload read outside HTTP, such as a realtime socket command, passes the same steps in the same order and fails with the same errors:
 * the config is checked, the variant is resolved by the discriminator, a UUID or signed 64-bit value that is not canonical is refused, the discriminator is removed when the config asks,
 * the payload is transformed with `transformOptions`, and the instance is validated with `validatorOptions`.
 * @param {TApiRouteDiscriminatedDtoProperties} config - Discriminated body config, the same object a route declares under `dto[EApiDtoType.BODY]`.
 * @param {unknown} payload - Payload as the client sent it.
 * @param {string} context - Names the payload in a config error, such as `ApiRouteCustom body`.
 * @returns {Promise<T>} The validated instance of the selected variant.
 * @throws {Error} When the config is invalid, a server-side error that names the context.
 * @throws {ApiRequestValidationException} When the payload sends a UUID or a signed 64-bit value in a form that is not canonical.
 * @throws {unknown} When the discriminator cannot be resolved, or the selected variant fails validation: the result of `exceptionFactory`, or a `BadRequestException` with the flattened messages without it.
 * An error that transformation throws, such as one from a consumer `@Transform`, propagates unchanged.
 * @template T - Union of the variant DTOs the config maps, which the caller names; it is not checked against the config.
 */
export async function ApiRouteValidateDiscriminatedBody<T extends object = object>(config: TApiRouteDiscriminatedDtoProperties, payload: unknown, context: string): Promise<T> {
	ApiRouteValidateDiscriminatedDtoProperties(config, context);

	let selectedDto: Type<unknown> | undefined;
	let instance: object | undefined;
	let validationErrors: Array<ValidationError> = [];

	try {
		selectedDto = ApiRouteResolveDiscriminatedDto(config, payload, context);
	} catch {
		validationErrors = [ApiRouteCreateDiscriminatedDtoValidationFailure(config, payload)];
	}

	if (selectedDto) {
		const uuidFailures: Array<ValidationError> = ApiRouteGetNonCanonicalUuidFailures(selectedDto, payload, "");

		if (uuidFailures.length > 0) {
			throw new ApiRequestValidationException(uuidFailures);
		}

		instance = plainToInstance(selectedDto as ClassConstructor<unknown>, ApiRoutePrepareDiscriminatedDtoPayload(config, payload), config.transformOptions) as object;
		validationErrors = await validate(instance, config.validatorOptions);
	}

	if (validationErrors.length > 0 || !instance) {
		throw config.exceptionFactory ? await config.exceptionFactory(validationErrors) : new BadRequestException(ApiRouteValidationFlattenErrors(validationErrors));
	}

	return instance as T;
}
