import { Body, Controller, HttpCode, HttpStatus, Post, RequestMethod } from "@nestjs/common";

import { ApiRouteCustom, ApiRouteValidateDiscriminatedBody, EApiDtoType } from "../../../src/index";
import { E2E_VALIDATE_BODY_CODES_CONFIG, E2E_VALIDATE_BODY_DEFAULT_CONFIG, E2E_VALIDATE_BODY_SOCKET_CONTEXT } from "./config";
import { E2eValidateBodyEntity } from "./entity";

/**
 * Describes the validated instance a handler received.
 * @param {object} body - Validated instance.
 * @returns {{ body: object; bodyClass: string }} Its class name and its values.
 */
function describeBody(body: object): { body: object; bodyClass: string } {
	return { body: { ...body }, bodyClass: body.constructor.name };
}

@Controller("validate-body/route")
export class E2eValidateBodyRouteController {
	@ApiRouteCustom<E2eValidateBodyEntity>({
		dto: { [EApiDtoType.BODY]: E2E_VALIDATE_BODY_CODES_CONFIG },
		resource: { action: "validateBody.codes", entity: E2eValidateBodyEntity },
		response: { status: HttpStatus.OK, type: undefined },
		route: { method: RequestMethod.POST, path: "codes" },
	})
	public codes(@Body() body: object): { body: object; bodyClass: string } {
		return describeBody(body);
	}

	@ApiRouteCustom<E2eValidateBodyEntity>({
		dto: { [EApiDtoType.BODY]: E2E_VALIDATE_BODY_DEFAULT_CONFIG },
		resource: { action: "validateBody.default", entity: E2eValidateBodyEntity },
		response: { status: HttpStatus.OK, type: undefined },
		route: { method: RequestMethod.POST, path: "default" },
	})
	public default(@Body() body: object): { body: object; bodyClass: string } {
		return describeBody(body);
	}
}

// Stands in for a realtime socket gateway: a plain handler with no pipe that validates the raw payload through the export.
@Controller("validate-body/export")
export class E2eValidateBodySocketController {
	@HttpCode(HttpStatus.OK)
	@Post("codes")
	public async codes(@Body() payload: unknown): Promise<{ body: object; bodyClass: string }> {
		return describeBody(await ApiRouteValidateDiscriminatedBody(E2E_VALIDATE_BODY_CODES_CONFIG, payload, E2E_VALIDATE_BODY_SOCKET_CONTEXT));
	}

	@HttpCode(HttpStatus.OK)
	@Post("default")
	public async default(@Body() payload: unknown): Promise<{ body: object; bodyClass: string }> {
		return describeBody(await ApiRouteValidateDiscriminatedBody(E2E_VALIDATE_BODY_DEFAULT_CONFIG, payload, E2E_VALIDATE_BODY_SOCKET_CONTEXT));
	}
}
