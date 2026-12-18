import { ExceptionDetailsForeignKeyViolationDTO, ExceptionDetailsReferenceNotValidDTO, ExceptionDetailsToManyUpdateKeyDTO, ExceptionDetailsWriteForeignKeyViolationDTO } from "@class/utility/dto/exception/details";
import { SWAGGER_METADATA_CONSTANT } from "@constant/swagger";
import { EApiRouteType } from "@enum/decorator/api";
import { EApiExceptionDetailsType } from "@enum/utility";
import { HttpStatus } from "@nestjs/common";
import { DtoGenerateException } from "@utility/dto/generate/exception.utility";
import { DtoGenerateRouteException } from "@utility/dto/generate/route-exception.utility";
import { describe, expect, it } from "vitest";

/**
 * Gives the schema reference of a DTO.
 * @param {{ name: string }} dto - The DTO.
 * @returns {string} The reference.
 */
function reference(dto: { name: string }): string {
	return `#/components/schemas/${dto.name}`;
}

describe("DtoGenerateRouteException", () => {
	it.each([EApiRouteType.CREATE, EApiRouteType.UPDATE, EApiRouteType.PARTIAL_UPDATE])("describes on the 400 of a generated %s the foreign key details that name the body property", (routeType: EApiRouteType) => {
		const dto = DtoGenerateRouteException(HttpStatus.BAD_REQUEST, routeType);
		const details: { discriminator: { mapping: unknown } } = Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, dto.prototype as object, "details") as { discriminator: { mapping: unknown } };

		expect(dto.name).toBe("ExceptionWriteBadRequestDTO");
		expect(dto).toBe(DtoGenerateRouteException(HttpStatus.BAD_REQUEST, EApiRouteType.CREATE));
		expect(dto).not.toBe(DtoGenerateException(HttpStatus.BAD_REQUEST));
		expect(details.discriminator.mapping).toEqual({ [EApiExceptionDetailsType.FOREIGN_KEY_VIOLATION]: reference(ExceptionDetailsWriteForeignKeyViolationDTO), [EApiExceptionDetailsType.REFERENCE_NOT_VALID]: reference(ExceptionDetailsReferenceNotValidDTO), [EApiExceptionDetailsType.TO_MANY_UPDATE_KEY]: reference(ExceptionDetailsToManyUpdateKeyDTO) });
		expect(Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, ExceptionDetailsWriteForeignKeyViolationDTO.prototype as object, "property")).toMatchObject({ description: expect.stringContaining("body property whose value names no row") as string, maxLength: 128, minLength: 1, required: false });
	});

	it.each([
		[HttpStatus.BAD_REQUEST, undefined],
		[HttpStatus.BAD_REQUEST, EApiRouteType.GET],
		[HttpStatus.BAD_REQUEST, EApiRouteType.DELETE],
		[HttpStatus.CONFLICT, EApiRouteType.CREATE],
		[HttpStatus.CONFLICT, EApiRouteType.DELETE],
	])("gives %i on a %s route the shared DTO, whose foreign key details name no property", (status: HttpStatus, routeType: EApiRouteType | undefined) => {
		expect(DtoGenerateRouteException(status, routeType)).toBe(DtoGenerateException(status));
		expect(Reflect.getMetadata(SWAGGER_METADATA_CONSTANT.MODEL_PROPERTIES, ExceptionDetailsForeignKeyViolationDTO.prototype as object, "property")).toBeUndefined();
	});

	it("keeps DtoGenerateException one argument and public", () => {
		expect(DtoGenerateException).toHaveLength(1);
	});
});
