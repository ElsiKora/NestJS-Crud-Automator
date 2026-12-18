import "reflect-metadata";

import type { HttpException } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

import type { TApiRouteDiscriminatedDtoProperties } from "../../src/index";

import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiRequestValidationException, ApiRouteValidateDiscriminatedBody } from "../../src/index";
import { E2E_VALIDATE_BODY_CODES_CONFIG, E2E_VALIDATE_BODY_DEFAULT_CONFIG, E2E_VALIDATE_BODY_SOCKET_CONTEXT, E2eValidateBodyEmailDto, E2eValidateBodyPhoneDto, E2eValidateBodyRouteController, E2eValidateBodySocketController } from "./discriminated-body-validate";

interface IE2eAnswer {
	body: unknown;
	status: number;
}

const UPPER_CASE_UUID: string = "3F2504E0-4F89-41D3-9A0C-0305E82C3301";

const PAYLOADS: Array<{ name: string; payload: unknown }> = [
	{ name: "an email command", payload: { channel: "email", email: "user@example.com", ownerId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301" } },
	{ name: "a phone command whose value the variant trims", payload: { channel: "phone", phone: "  +10000000000  " } },
	{ name: "an array", payload: [{ channel: "email", email: "user@example.com" }] },
	{ name: "a missing discriminator", payload: { email: "user@example.com" } },
	{ name: "an unknown discriminator", payload: { channel: "rejected-secret-value", email: "user@example.com" } },
	{ name: "a non-string discriminator", payload: { channel: 7, email: "user@example.com" } },
	{ name: "an upper-case UUID next to an invalid email", payload: { channel: "email", email: "not-an-email", ownerId: UPPER_CASE_UUID } },
	{ name: "a variant failure", payload: { channel: "email", email: "not-an-email" } },
	{ name: "a value that fails after the variant trims it", payload: { channel: "phone", phone: "  12  " } },
	{ name: "a property the variant does not declare", payload: { channel: "phone", extra: true, phone: "+10000000000" } },
];

/**
 * Answers a payload as an HTTP route answers it, by running the export in process.
 * @param {TApiRouteDiscriminatedDtoProperties} config - Discriminated body config.
 * @param {unknown} payload - Payload as the client sent it.
 * @returns {Promise<IE2eAnswer>} The status and the body a route would send.
 */
async function answerInProcess(config: TApiRouteDiscriminatedDtoProperties, payload: unknown): Promise<IE2eAnswer> {
	try {
		const instance: object = await ApiRouteValidateDiscriminatedBody(config, payload, E2E_VALIDATE_BODY_SOCKET_CONTEXT);

		return { body: { body: { ...instance }, bodyClass: instance.constructor.name }, status: 200 };
	} catch (error) {
		return { body: (error as HttpException).getResponse(), status: (error as HttpException).getStatus() };
	}
}

describe("ApiRouteValidateDiscriminatedBody against an @ApiRouteCustom discriminated body (E2E)", () => {
	let app: NestFastifyApplication;

	/**
	 * Posts a JSON payload.
	 * @param {string} url - Route URL.
	 * @param {unknown} payload - Payload.
	 * @returns {Promise<IE2eAnswer>} Status and JSON body.
	 */
	async function post(url: string, payload: unknown): Promise<IE2eAnswer> {
		const response: { json: () => unknown; statusCode: number } = await app.inject({ headers: { "content-type": "application/json" }, method: "POST", payload: JSON.stringify(payload), url });

		return { body: response.json(), status: response.statusCode };
	}

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [E2eValidateBodyRouteController, E2eValidateBodySocketController],
			imports: [ApiAuthorizationModule.forRoot()],
		}).compile();

		app = moduleReference.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
		await app.init();
		await app.getHttpAdapter().getInstance().ready();
	});

	afterAll(async () => {
		await app.close();
	});

	describe.each([
		{ config: E2E_VALIDATE_BODY_DEFAULT_CONFIG, mode: "default" },
		{ config: E2E_VALIDATE_BODY_CODES_CONFIG, mode: "codes" },
	])("with the $mode config", ({ config, mode }: { config: TApiRouteDiscriminatedDtoProperties; mode: string }) => {
		it.each(PAYLOADS)("answers $name identically through the route, a handler that calls the export, and the export in process", async ({ payload }: { payload: unknown }) => {
			const routeAnswer: IE2eAnswer = await post(`/validate-body/route/${mode}`, payload);
			const exportAnswer: IE2eAnswer = await post(`/validate-body/export/${mode}`, payload);

			expect(exportAnswer).toEqual(routeAnswer);
			expect(await answerInProcess(config, payload)).toEqual(routeAnswer);
		});

		it("returns the variant instance without the discriminator, as the route handler receives it", async () => {
			const routeAnswer: IE2eAnswer = await post(`/validate-body/route/${mode}`, { channel: "phone", phone: "  +10000000000  " });
			const instance: object = await ApiRouteValidateDiscriminatedBody(config, { channel: "phone", phone: "  +10000000000  " }, E2E_VALIDATE_BODY_SOCKET_CONTEXT);

			expect(routeAnswer).toEqual({ body: { body: { phone: "+10000000000" }, bodyClass: E2eValidateBodyPhoneDto.name }, status: 200 });
			expect(instance).toBeInstanceOf(E2eValidateBodyPhoneDto);
		});

		it("refuses an upper-case UUID with ApiRequestValidationException before the variant validates, whatever the factory", async () => {
			const error: unknown = await ApiRouteValidateDiscriminatedBody(config, { channel: "email", email: "not-an-email", ownerId: UPPER_CASE_UUID }, E2E_VALIDATE_BODY_SOCKET_CONTEXT).catch((caught: unknown): unknown => caught);
			const routeAnswer: IE2eAnswer = await post(`/validate-body/route/${mode}`, { channel: "email", email: "not-an-email", ownerId: UPPER_CASE_UUID });

			expect(error).toBeInstanceOf(ApiRequestValidationException);
			expect(routeAnswer).toEqual({ body: (error as ApiRequestValidationException).getResponse(), status: 400 });
		});
	});

	it("answers the default config with the flattened messages and never echoes a rejected discriminator", async () => {
		expect(await post("/validate-body/export/default", { channel: "rejected-secret-value", email: "user@example.com" })).toEqual({
			body: { error: "Bad Request", message: ["channel has invalid discriminator value. must be one of: 'email', 'phone'"], statusCode: 400 },
			status: 400,
		});
		expect(await post("/validate-body/export/default", { channel: "email", email: "not-an-email" })).toEqual({ body: { error: "Bad Request", message: ["email must be an email"], statusCode: 400 }, status: 400 });
	});

	it("answers the codes-only config with codes alone", async () => {
		expect(await post("/validate-body/export/codes", { channel: "rejected-secret-value", email: "user@example.com" })).toEqual({ body: { code: "VALIDATION_FAILED", errors: [{ path: "channel", rule: "mustMatchDiscriminatorMapping" }] }, status: 400 });
		expect(await post("/validate-body/export/codes", { channel: "email", email: "not-an-email" })).toEqual({ body: { code: "VALIDATION_FAILED", errors: [{ path: "email", rule: "isEmail" }] }, status: 400 });
	});

	it("validates an email command to the email variant", async () => {
		const instance: object = await ApiRouteValidateDiscriminatedBody(E2E_VALIDATE_BODY_CODES_CONFIG, { channel: "email", email: "user@example.com" }, E2E_VALIDATE_BODY_SOCKET_CONTEXT);

		expect(instance).toBeInstanceOf(E2eValidateBodyEmailDto);
		expect(instance).toEqual({ email: "user@example.com" });
	});
});
