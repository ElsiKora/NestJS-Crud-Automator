import type { TransformFnParams } from "class-transformer";

import { DtoFormBodySource } from "@class/utility/dto/form-body-source.class";
import { REQUEST_WIRE_DTO_CONSTANT } from "@constant/dto/request-wire.constant";
import { EApiDtoType } from "@enum/decorator/api";
import { ClassTransformerAutomatorTransform } from "@utility/class-transformer/automator-transform.utility";
import { GetAutoDtoContext } from "@utility/get/auto-dto-context.utility";

/**
 * Registers the request transform of a property whose value reads differently in text and in JSON.
 * A property of a generated QUERY or PARAMETERS DTO always reads text. Any other property reads JSON, unless the value came in a form or multipart body;
 * the text reading stays on its transform for `DtoRequestWireBindDto`, which puts it in place of this transform in a DTO class that a route reads from a query or a path.
 * @param {(parameters: TransformFnParams) => unknown} readText - Reads the value of a query, a path, or a form or multipart body.
 * @param {(parameters: TransformFnParams) => unknown} readJson - Reads the value of a JSON body.
 * @returns {PropertyDecorator} Decorator that registers the transform on the property.
 */
export function DtoRequestWireTransform(readText: (parameters: TransformFnParams) => unknown, readJson: (parameters: TransformFnParams) => unknown): PropertyDecorator {
	const read = (parameters: TransformFnParams): unknown => (DtoFormBodySource.has(parameters.obj) ? readText(parameters) : readJson(parameters));

	Reflect.defineMetadata(REQUEST_WIRE_DTO_CONSTANT.TEXT_PARSER_METADATA_KEY, readText, read);

	return (target: object, propertyKey: string | symbol): void => {
		const dtoType: EApiDtoType | undefined = GetAutoDtoContext(target)?.dtoType;

		ClassTransformerAutomatorTransform(dtoType === EApiDtoType.QUERY || dtoType === EApiDtoType.PARAMETERS ? readText : read, { toClassOnly: true })(target, propertyKey);
	};
}
