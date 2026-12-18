import type { Type } from "@nestjs/common";

import { ExceptionDetailsReferenceNotValidDTO, ExceptionDetailsToManyUpdateKeyDTO, ExceptionDetailsWriteForeignKeyViolationDTO } from "@class/utility/dto/exception/details";
import { ApiPropertyObject } from "@decorator/api/property/object.decorator";
import { EApiRouteType } from "@enum/decorator/api/route/type.enum";
import { EApiExceptionDetailsType } from "@enum/utility/exception-details-type.enum";
import { HttpStatus } from "@nestjs/common";
import { ApiExtraModels } from "@nestjs/swagger";
import { DtoGenerateException } from "@utility/dto/generate/exception.utility";
import { DtoSetGeneratedName } from "@utility/dto/set-generated-name.utility";

// The routes whose foreign key refusal can name the body property that names no row
const WRITE_ROUTE_TYPES: ReadonlySet<EApiRouteType | undefined> = new Set<EApiRouteType | undefined>([EApiRouteType.CREATE, EApiRouteType.PARTIAL_UPDATE, EApiRouteType.UPDATE]);

// The 400 details of a generated write, whose foreign key variant names the body property
const WRITE_BAD_REQUEST_DETAILS: Readonly<Record<string, Type<unknown>>> = {
	[EApiExceptionDetailsType.FOREIGN_KEY_VIOLATION]: ExceptionDetailsWriteForeignKeyViolationDTO,
	[EApiExceptionDetailsType.REFERENCE_NOT_VALID]: ExceptionDetailsReferenceNotValidDTO,
	[EApiExceptionDetailsType.TO_MANY_UPDATE_KEY]: ExceptionDetailsToManyUpdateKeyDTO,
};

let writeBadRequestDto: Type<unknown> | undefined;

/**
 * Gives a generated controller route the exception DTO of one status: `DtoGenerateException(status)`, except the `400` of a generated CREATE, UPDATE or PARTIAL_UPDATE.
 * That one is `ExceptionWriteBadRequestDTO`, the `400` DTO whose foreign key details add the optional `property` that only the generated write runtime sends, so no custom route and no other status documents it.
 * @param {number} httpStatus - The HTTP status code for the exception.
 * @param {EApiRouteType | undefined} generatedRouteType - Type of the generated route.
 * @returns {Type<unknown>} The exception DTO of the status on that route.
 */
export function DtoGenerateRouteException(httpStatus: number, generatedRouteType: EApiRouteType | undefined): Type<unknown> {
	if (httpStatus !== (HttpStatus.BAD_REQUEST as number) || !WRITE_ROUTE_TYPES.has(generatedRouteType)) {
		return DtoGenerateException(httpStatus);
	}

	if (writeBadRequestDto) {
		return writeBadRequestDto;
	}

	const BadRequestDto: Type<object> = DtoGenerateException(HttpStatus.BAD_REQUEST) as Type<object>;

	class GeneratedWriteBadRequestDTO extends BadRequestDto {
		@ApiPropertyObject({
			description: "details",
			discriminator: {
				mapping: WRITE_BAD_REQUEST_DETAILS,
				propertyName: "type",
				shouldKeepDiscriminatorProperty: true,
			},
			entity: { name: "Error" },
			isRequired: false,
			isResponse: true,
			type: Object.values(WRITE_BAD_REQUEST_DETAILS),
		})
		details?: Record<string, unknown>;
	}

	ApiExtraModels(...Object.values(WRITE_BAD_REQUEST_DETAILS))(GeneratedWriteBadRequestDTO);
	DtoSetGeneratedName(GeneratedWriteBadRequestDTO, "ExceptionWriteBadRequestDTO", `HTTP status ${String(HttpStatus.BAD_REQUEST)} of a generated write`);
	writeBadRequestDto = GeneratedWriteBadRequestDTO;

	return GeneratedWriteBadRequestDTO;
}
