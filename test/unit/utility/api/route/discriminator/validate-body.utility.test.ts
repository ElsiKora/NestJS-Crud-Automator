import "reflect-metadata";

import type { TApiRouteDiscriminatedDtoProperties } from "@type/decorator/api/route";

import { ApiRequestValidationException } from "@class/api/request-validation-exception.class";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { ApiRouteValidateDiscriminatedBody } from "@utility/api/route/discriminator/validate-body.utility";
import { ValidationError } from "class-validator";
import { describe, expect, it, vi } from "vitest";

import { RouteDiscriminatorUnusedDto, RouteDiscriminatorValidateEmailDto, RouteDiscriminatorValidatePhoneDto } from "./fixture";

const CONTEXT: string = "Socket command body";
const UNKNOWN_MESSAGE: string = "channel has invalid discriminator value. must be one of: 'email', 'phone'";

/**
 * Builds the discriminated body config the tests validate with.
 * @param {Partial<TApiRouteDiscriminatedDtoProperties>} [overrides] - Fields that replace the defaults.
 * @returns {TApiRouteDiscriminatedDtoProperties} The config.
 */
function createConfig(overrides: Partial<TApiRouteDiscriminatedDtoProperties> = {}): TApiRouteDiscriminatedDtoProperties {
	return {
		discriminator: {
			mapping: {
				email: RouteDiscriminatorValidateEmailDto,
				phone: RouteDiscriminatorValidatePhoneDto,
			},
			propertyName: "channel",
		},
		type: [RouteDiscriminatorValidateEmailDto, RouteDiscriminatorValidatePhoneDto],
		...overrides,
	};
}

/**
 * Runs the validation and returns what it threw.
 * @param {TApiRouteDiscriminatedDtoProperties} config - Discriminated body config.
 * @param {unknown} payload - Payload to validate.
 * @returns {Promise<unknown>} The thrown value.
 */
async function captureError(config: TApiRouteDiscriminatedDtoProperties, payload: unknown): Promise<unknown> {
	return await ApiRouteValidateDiscriminatedBody(config, payload, CONTEXT).then(
		(): never => {
			throw new Error("validation passed");
		},
		(error: unknown): unknown => error,
	);
}

describe("ApiRouteValidateDiscriminatedBody", () => {
	describe("a valid payload", () => {
		it("returns the validated instance of the variant the discriminator selects", async () => {
			const instance: object = await ApiRouteValidateDiscriminatedBody(createConfig(), { channel: "email", email: "user@example.com" }, CONTEXT);

			expect(instance).toBeInstanceOf(RouteDiscriminatorValidateEmailDto);
			expect(instance).toEqual({ channel: "email", email: "user@example.com" });
		});

		it("transforms the payload with the variant's own transformers", async () => {
			const instance: RouteDiscriminatorValidateEmailDto | RouteDiscriminatorValidatePhoneDto = await ApiRouteValidateDiscriminatedBody<RouteDiscriminatorValidateEmailDto | RouteDiscriminatorValidatePhoneDto>(createConfig(), { channel: "phone", phone: "  +10000000000  " }, CONTEXT);

			expect(instance).toBeInstanceOf(RouteDiscriminatorValidatePhoneDto);
			expect(instance instanceof RouteDiscriminatorValidatePhoneDto && instance.phone).toBe("+10000000000");
		});

		it("removes the discriminator before transformation when the config asks", async () => {
			const config: TApiRouteDiscriminatedDtoProperties = createConfig();
			config.discriminator.shouldKeepDiscriminatorProperty = false;

			const instance: object = await ApiRouteValidateDiscriminatedBody(config, { channel: "email", email: "user@example.com" }, CONTEXT);

			expect(instance).toBeInstanceOf(RouteDiscriminatorValidateEmailDto);
			expect((instance as RouteDiscriminatorValidateEmailDto).channel).toBeUndefined();
		});

		it("passes transformOptions to transformation", async () => {
			const error: unknown = await captureError(createConfig({ transformOptions: { excludeExtraneousValues: true } }), { channel: "email", email: "user@example.com" });

			expect((error as BadRequestException).getResponse()).toEqual({ error: "Bad Request", message: ["email must be an email"], statusCode: 400 });
		});

		it("does not leave the payload it was given changed", async () => {
			const payload: Record<string, unknown> = { channel: "phone", phone: "  +10000000000  " };

			await ApiRouteValidateDiscriminatedBody(createConfig(), payload, CONTEXT);

			expect(payload).toEqual({ channel: "phone", phone: "  +10000000000  " });
		});
	});

	describe("a config failure", () => {
		it("throws a server-side config error that names the context before it reads the payload", async () => {
			const exceptionFactory = vi.fn((): Error => new Error("factory"));
			const config: TApiRouteDiscriminatedDtoProperties = createConfig({ exceptionFactory, type: [RouteDiscriminatorValidateEmailDto, RouteDiscriminatorUnusedDto] });

			const error: unknown = await captureError(config, "not an object");

			expect(error).toBeInstanceOf(Error);
			expect(error).not.toBeInstanceOf(BadRequestException);
			expect((error as Error).message).toContain(`${CONTEXT} discriminator config error`);
			expect(exceptionFactory).not.toHaveBeenCalled();
		});
	});

	describe("a discriminator that cannot be resolved", () => {
		it.each([
			{ message: "body must be an object", name: "an array", payload: [{ channel: "email" }], property: "body" },
			{ message: "body must be an object", name: "a string", payload: "email", property: "body" },
			{ message: "body must be an object", name: "null", payload: null, property: "body" },
			{ message: "channel is missing required discriminator field 'channel'", name: "a missing discriminator", payload: { email: "user@example.com" }, property: "channel" },
			{ message: UNKNOWN_MESSAGE, name: "an unknown discriminator", payload: { channel: "rejected-secret-value", email: "user@example.com" }, property: "channel" },
			{ message: UNKNOWN_MESSAGE, name: "a non-string discriminator", payload: { channel: 7, email: "user@example.com" }, property: "channel" },
			{ message: UNKNOWN_MESSAGE, name: "an empty discriminator", payload: { channel: "", email: "user@example.com" }, property: "channel" },
			{ message: UNKNOWN_MESSAGE, name: "an inherited object key", payload: { channel: "constructor", email: "user@example.com" }, property: "channel" },
		])("answers $name with a bad request that does not echo the value", async ({ message, payload }) => {
			const error: unknown = await captureError(createConfig(), payload);

			expect(error).toBeInstanceOf(BadRequestException);
			expect(error).not.toBeInstanceOf(ApiRequestValidationException);
			expect((error as BadRequestException).getResponse()).toEqual({ error: "Bad Request", message: [message], statusCode: 400 });
			expect(JSON.stringify((error as BadRequestException).getResponse())).not.toContain("rejected-secret-value");
		});

		it.each([
			{ message: "body must be an object", payload: 5, property: "body" },
			{ message: UNKNOWN_MESSAGE, payload: { channel: "fax" }, property: "channel" },
		])("throws the exception factory result for one synthetic failure on $property", async ({ message, payload, property }) => {
			const thrown: ConflictException = new ConflictException("codes only");
			const exceptionFactory = vi.fn((_errors: Array<ValidationError>): ConflictException => thrown);

			const error: unknown = await captureError(createConfig({ exceptionFactory }), payload);

			expect(error).toBe(thrown);
			expect(exceptionFactory).toHaveBeenCalledTimes(1);
			expect(exceptionFactory.mock.lastCall?.[0]).toEqual([Object.assign(new ValidationError(), { children: [], constraints: { mustMatchDiscriminatorMapping: message }, property })]);
		});
	});

	describe("a value that is not canonical", () => {
		it("refuses an upper-case UUID with a request validation exception, before validation and without the exception factory", async () => {
			const exceptionFactory = vi.fn((): Error => new Error("factory"));

			const error: unknown = await captureError(createConfig({ exceptionFactory }), { channel: "email", email: "not-an-email", ownerId: "3F2504E0-4F89-41D3-9A0C-0305E82C3301" });

			expect(error).toBeInstanceOf(ApiRequestValidationException);
			expect((error as ApiRequestValidationException).validationErrors).toEqual([expect.objectContaining({ constraints: { uuidNotCanonical: expect.any(String) as string }, property: "ownerId" })]);
			expect(exceptionFactory).not.toHaveBeenCalled();
		});

		it("accepts the lower-case form of the same UUID", async () => {
			const instance: object = await ApiRouteValidateDiscriminatedBody(createConfig(), { channel: "email", email: "user@example.com", ownerId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301" }, CONTEXT);

			expect((instance as RouteDiscriminatorValidateEmailDto).ownerId).toBe("3f2504e0-4f89-41d3-9a0c-0305e82c3301");
		});
	});

	describe("a variant that fails validation", () => {
		it("answers a bad request with the flattened messages without an exception factory", async () => {
			const error: unknown = await captureError(createConfig(), { channel: "email", email: "not-an-email" });

			expect(error).toBeInstanceOf(BadRequestException);
			expect((error as BadRequestException).getResponse()).toEqual({ error: "Bad Request", message: ["email must be an email"], statusCode: 400 });
		});

		it("validates the transformed value", async () => {
			const error: unknown = await captureError(createConfig(), { channel: "phone", phone: "  12  " });

			expect((error as BadRequestException).getResponse()).toEqual({ error: "Bad Request", message: ["phone must be longer than or equal to 5 characters"], statusCode: 400 });
		});

		it("passes validatorOptions to validation", async () => {
			const error: unknown = await captureError(createConfig({ validatorOptions: { forbidNonWhitelisted: true, whitelist: true } }), { channel: "email", email: "user@example.com", extra: true });

			expect((error as BadRequestException).getResponse()).toEqual({ error: "Bad Request", message: ["property extra should not exist"], statusCode: 400 });
		});

		it("throws the result of an async exception factory with the native class-validator errors", async () => {
			const thrown: ConflictException = new ConflictException("codes only");
			const exceptionFactory = vi.fn(async (_errors: Array<ValidationError>): Promise<ConflictException> => await Promise.resolve(thrown));

			const error: unknown = await captureError(createConfig({ exceptionFactory, validatorOptions: { validationError: { target: false, value: false } } }), { channel: "email", email: "not-an-email" });

			expect(error).toBe(thrown);
			expect(exceptionFactory.mock.lastCall?.[0]).toEqual([expect.objectContaining({ constraints: { isEmail: "email must be an email" }, property: "email" })]);
			const errors: Array<ValidationError> = exceptionFactory.mock.lastCall?.[0] ?? [];

			expect(errors[0]).toBeInstanceOf(ValidationError);
			expect(Object.hasOwn(errors[0] as object, "value")).toBe(false);
		});
	});

	describe("a transformer that throws", () => {
		it("propagates its error unchanged and does not call the exception factory", async () => {
			const exceptionFactory = vi.fn((): Error => new Error("factory"));

			const error: unknown = await captureError(createConfig({ exceptionFactory }), { channel: "phone", phone: "throw" });

			expect(error).toBeInstanceOf(TypeError);
			expect((error as TypeError).message).toBe("phone transform failed");
			expect(exceptionFactory).not.toHaveBeenCalled();
		});
	});
});
