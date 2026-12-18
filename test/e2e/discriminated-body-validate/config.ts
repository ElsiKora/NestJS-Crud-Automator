import type { ValidationError } from "class-validator";

import type { TApiRouteDiscriminatedDtoProperties } from "../../../src/index";

import { BadRequestException } from "@nestjs/common";

import { E2eValidateBodyEmailDto, E2eValidateBodyPhoneDto } from "./dto";

export const E2E_VALIDATE_BODY_SOCKET_CONTEXT: string = "E2e socket command body";

/**
 * Builds a discriminated body config that the custom route and the socket-like export share.
 * @param {boolean} isCodesOnly - Whether the config answers through a codes-only exception factory.
 * @returns {TApiRouteDiscriminatedDtoProperties} The config.
 */
function createConfig(isCodesOnly: boolean): TApiRouteDiscriminatedDtoProperties {
	return {
		discriminator: {
			mapping: {
				email: E2eValidateBodyEmailDto,
				phone: E2eValidateBodyPhoneDto,
			},
			propertyName: "channel",
			shouldKeepDiscriminatorProperty: false,
		},
		...(isCodesOnly
			? {
					exceptionFactory: async (errors: Array<ValidationError>): Promise<BadRequestException> =>
						await Promise.resolve(
							new BadRequestException({
								code: "VALIDATION_FAILED",
								errors: errors.flatMap((error: ValidationError): Array<{ path: string; rule: string }> => Object.keys(error.constraints ?? {}).map((rule: string): { path: string; rule: string } => ({ path: error.property, rule }))),
							}),
						),
				}
			: {}),
		type: [E2eValidateBodyEmailDto, E2eValidateBodyPhoneDto],
		validatorOptions: {
			forbidNonWhitelisted: true,
			validationError: { target: false, value: false },
			whitelist: true,
		},
	};
}

export const E2E_VALIDATE_BODY_CODES_CONFIG: TApiRouteDiscriminatedDtoProperties = createConfig(true);

export const E2E_VALIDATE_BODY_DEFAULT_CONFIG: TApiRouteDiscriminatedDtoProperties = createConfig(false);
