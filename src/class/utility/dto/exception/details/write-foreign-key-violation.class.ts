import type { IApiBaseEntity } from "@interface/api-base-entity.interface";

import { ApiPropertyEnum } from "@decorator/api/property/enum.decorator";
import { ApiPropertyString } from "@decorator/api/property/string.decorator";
import { EApiPropertyStringType } from "@enum/decorator/api";
import { EApiExceptionDetailsType } from "@enum/utility/exception-details-type.enum";

const DETAILS_ENTITY: IApiBaseEntity = { name: "ErrorDetails" };

const DETAILS_MIN_LENGTH_PROPERTY: number = 1;
const DETAILS_MAX_LENGTH_PROPERTY: number = 128;

const DETAILS_PATTERN_PROPERTY: string = String.raw`/^[\s\S]{1,128}$/`;

// The foreign key refusal of a generated CREATE, UPDATE or PARTIAL_UPDATE, the only one that can tell which body property names no row; like every foreign key refusal it carries no driver text.
export class ExceptionDetailsWriteForeignKeyViolationDTO {
	@ApiPropertyString({
		description: "body property whose value names no row, by the name the client sent it under: present when the database names the violated foreign key, the key is over one column of the route entity, and the value written is the value the client sent",
		entity: DETAILS_ENTITY,
		exampleValue: "ownerId",
		format: EApiPropertyStringType.STRING,
		isRequired: false,
		isResponse: true,
		maxLength: DETAILS_MAX_LENGTH_PROPERTY,
		minLength: DETAILS_MIN_LENGTH_PROPERTY,
		pattern: DETAILS_PATTERN_PROPERTY,
	})
	property?: string;

	@ApiPropertyEnum({
		entity: DETAILS_ENTITY,
		enum: { FOREIGN_KEY_VIOLATION: EApiExceptionDetailsType.FOREIGN_KEY_VIOLATION },
		enumName: "ExceptionDetailsForeignKeyViolationType",
		exampleValue: EApiExceptionDetailsType.FOREIGN_KEY_VIOLATION,
		isRequired: true,
		isResponse: true,
	})
	type: EApiExceptionDetailsType.FOREIGN_KEY_VIOLATION = EApiExceptionDetailsType.FOREIGN_KEY_VIOLATION;
}
