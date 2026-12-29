import "reflect-metadata";

import type { CanActivate, INestApplication, Type } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { Repository } from "typeorm";

import { Body, Controller, HttpStatus, Module, Param, Post, Query, RequestMethod } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { ApiBody, ApiProperty, DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { Column, DataSource, Entity, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiMethod, ApiPropertyDescribe, ApiPropertyObject, ApiRouteCustom, ApiService, ApiServiceBase, EApiAuthenticationType, EApiDtoType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../src/index";
import { expectEveryComponentToBeReachable } from "./expect-every-component-to-be-reachable";

import { expectEveryArrayKeywordAtItsPlace } from "./expect-every-array-keyword-at-its-place";

type TSwaggerMethod = "delete" | "get" | "patch" | "post" | "put";
type TSwaggerOperation = NonNullable<NonNullable<OpenAPIObject["paths"][string]>[TSwaggerMethod]>;

class SwaggerEntity {
	public id?: string;
}

@Entity("swagger_auto_dto_entities")
class SwaggerAutoDtoEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe({
		description: "id",
		exampleValue: "auto-id",
		format: EApiPropertyStringType.STRING,
		maxLength: 64,
		minLength: 1,
		pattern: "/^.+$/",
		type: EApiPropertyDescribeType.STRING,
	})
	public id!: string;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe({
		description: "name",
		exampleValue: "Auto",
		format: EApiPropertyStringType.STRING,
		maxLength: 64,
		minLength: 1,
		pattern: "/^.+$/",
		type: EApiPropertyDescribeType.STRING,
	})
	public name!: string;

	@Column({ nullable: true, type: "varchar" })
	@ApiPropertyDescribe({
		description: "internal reference",
		exampleValue: "internal-1",
		format: EApiPropertyStringType.STRING,
		isAutoDtoEnabled: false,
		maxLength: 64,
		minLength: 1,
		pattern: "/^.+$/",
		properties: {
			[EApiRouteType.CREATE]: {
				[EApiDtoType.BODY]: { isEnabled: true },
			},
			[EApiRouteType.GET]: {
				[EApiDtoType.RESPONSE]: { isEnabled: true },
			},
		},
		type: EApiPropertyDescribeType.STRING,
	})
	public internalReference?: string;
}

class SwaggerRegistrationPayloadDto {
	@ApiProperty()
	public provider!: string;

	@ApiProperty()
	public channel!: string;

	@ApiProperty()
	public identifier!: string;

	@ApiProperty()
	public password!: string;
}

class SwaggerRequestBodyDto {
	@ApiProperty({ type: SwaggerRegistrationPayloadDto })
	public payload!: SwaggerRegistrationPayloadDto;
}

class SwaggerParametersDto {
	@ApiProperty()
	public id!: string;
}

class SwaggerQueryDto {
	@ApiProperty()
	public filter!: string;
}

class SwaggerEmailRegistrationBodyDto {
	@ApiProperty()
	public channel!: string;

	@ApiProperty()
	public email!: string;
}

class SwaggerUsernameRegistrationBodyDto {
	@ApiProperty()
	public channel!: string;

	@ApiProperty()
	public username!: string;
}

class SwaggerVerificationResponseDto {
	@ApiProperty()
	public mode!: string;

	@ApiProperty()
	public verificationToken!: string;
}

class SwaggerSessionResponseDto {
	@ApiProperty()
	public mode!: string;

	@ApiProperty()
	public sessionToken!: string;
}

class SwaggerExecutionPendingDto {
	@ApiProperty()
	public executionId!: string;
}

class SwaggerExecutionRedirectedDto {
	@ApiProperty()
	public provider!: string;
}

class SwaggerNestedEmailPayloadDto {
	@ApiProperty()
	public channel!: string;

	@ApiProperty()
	public email!: string;
}

class SwaggerNestedPhonePayloadDto {
	@ApiProperty()
	public channel!: string;

	@ApiProperty()
	public phone!: string;
}

class SwaggerNestedDiscriminatorBodyDto {
	@ApiPropertyObject({
		discriminator: {
			mapping: {
				email: SwaggerNestedEmailPayloadDto,
				phone: SwaggerNestedPhonePayloadDto,
			},
			propertyName: "channel",
			shouldKeepDiscriminatorProperty: true,
		},
		entity: SwaggerEntity,
		isRequired: true,
		shouldValidateNested: true,
		type: [SwaggerNestedEmailPayloadDto, SwaggerNestedPhonePayloadDto],
	})
	public payload!: SwaggerNestedEmailPayloadDto | SwaggerNestedPhonePayloadDto;
}

// The documentation requests never reach a guarded handler; @nestjs/core 12.5 refuses a guard without canActivate when it binds the routes.
class SwaggerAuthenticationGuard implements CanActivate {
	public canActivate(): boolean {
		return true;
	}
}

// The documentation app never queries; its controllers use a repository of an in-memory DataSource.
const swaggerDataSource: DataSource = new DataSource({ database: ":memory:", entities: [SwaggerAutoDtoEntity], type: "better-sqlite3" });

@ApiService<SwaggerAutoDtoEntity>({ entity: SwaggerAutoDtoEntity })
class SwaggerGeneratedService extends ApiServiceBase<SwaggerAutoDtoEntity> {
	public get repository(): Repository<SwaggerAutoDtoEntity> {
		return swaggerDataSource.getRepository(SwaggerAutoDtoEntity);
	}
}

class SwaggerGeneratedDefaultControllerBase {
	public service: SwaggerGeneratedService = new SwaggerGeneratedService();
}

class SwaggerGeneratedOverrideControllerBase {
	public service: SwaggerGeneratedService = new SwaggerGeneratedService();
}

const SwaggerGeneratedDefaultController = ApiController<SwaggerAutoDtoEntity>({
	entity: SwaggerAutoDtoEntity,
	name: "SwaggerAutoDtoResource",
	path: "swagger-generated-default",
	routes: {
		[EApiRouteType.CREATE]: {
			security: {
				authentication: {
					guard: SwaggerAuthenticationGuard as never,
					securityRequirements: [
						{
							bearerStrategies: ["userAccessToken"],
						},
					],
					type: EApiAuthenticationType.USER,
				},
			},
		},
		[EApiRouteType.DELETE]: {
			response: {
				headers: {
					"Set-Cookie": {
						description: "Clears refresh token cookie.",
						schema: {
							type: "string",
						},
					},
				},
			},
		},
		[EApiRouteType.GET]: {},
		[EApiRouteType.GET_LIST]: {},
		[EApiRouteType.PARTIAL_UPDATE]: {},
		[EApiRouteType.UPDATE]: {},
	},
})(SwaggerGeneratedDefaultControllerBase);

const SwaggerGeneratedOverrideController = ApiController<SwaggerAutoDtoEntity>({
	entity: SwaggerAutoDtoEntity,
	name: "SwaggerAutoDtoResource",
	path: "swagger-generated-override",
	routes: {
		[EApiRouteType.GET]: {
			documentation: {
				description: "Custom generated get description",
			},
		},
		[EApiRouteType.GET_LIST]: {
			documentation: {
				description: "Custom generated list description",
				operationId: "customGeneratedList",
				summary: "Custom generated list summary",
			},
		},
	},
})(SwaggerGeneratedOverrideControllerBase);

function createStreamRouteOptions(path: string, mediaTypes: Array<string> | undefined, type: Type<unknown> | undefined, status: HttpStatus = HttpStatus.OK, method: RequestMethod = RequestMethod.GET): Parameters<typeof ApiRouteCustom<SwaggerEntity>>[0] {
	return {
		documentation: mediaTypes ? { response: { mediaTypes } } : undefined,
		resource: {
			action: `swagger.${path}`,
			entity: SwaggerEntity,
		},
		response: {
			errors: { hasNotFound: true },
			status,
			type,
		},
		route: {
			method,
			path,
		},
		security: {
			authentication: {
				guard: SwaggerAuthenticationGuard as never,
				type: EApiAuthenticationType.USER,
			},
		},
		throttling: { default: { limit: 1, ttl: 60_000 } },
	};
}

@Controller("swagger")
class SwaggerDocumentationController {
	@Post("plain")
	public plain(@Body() body: SwaggerRequestBodyDto): SwaggerRequestBodyDto {
		return body;
	}

	@ApiMethod<SwaggerEntity>({
		metadata: {
			resource: {
				action: "swagger.method",
				entity: SwaggerEntity,
			},
			response: {
				status: HttpStatus.OK,
				type: undefined,
			},
			route: {
				method: RequestMethod.POST,
				path: "method",
				type: EApiRouteType.CREATE,
			},
		},
	})
	public method(@Body() body: SwaggerRequestBodyDto): SwaggerRequestBodyDto {
		return body;
	}

	@ApiRouteCustom<SwaggerEntity>({
		dto: {
			[EApiDtoType.BODY]: SwaggerRequestBodyDto,
			[EApiDtoType.PARAMETERS]: SwaggerParametersDto,
			[EApiDtoType.QUERY]: SwaggerQueryDto,
		},
		resource: {
			action: "swagger.custom",
			entity: SwaggerEntity,
		},
		response: {
			headers: {
				"X-Request-Id": {
					description: "Request correlation id.",
					schema: {
						type: "string",
					},
				},
			},
			status: HttpStatus.OK,
			type: undefined,
		},
		route: {
			method: RequestMethod.POST,
			path: "custom/:id",
		},
		security: {
			authentication: {
				guard: SwaggerAuthenticationGuard as never,
				securityRequirements: [
					{
						cookieStrategies: ["userRefreshTokenCookie"],
						securityStrategies: ["userSessionCsrf"],
					},
				],
				type: EApiAuthenticationType.USER,
			},
		},
	})
	public custom(@Param() parameters: SwaggerParametersDto, @Query() query: SwaggerQueryDto, @Body() body: SwaggerRequestBodyDto): Record<string, unknown> {
		return {
			body,
			parameters,
			query,
		};
	}

	@ApiRouteCustom<SwaggerAutoDtoEntity>({
		autoDto: {
			[EApiDtoType.BODY]: {},
		},
		resource: {
			action: "swagger.autoDto",
			entity: SwaggerAutoDtoEntity,
		},
		response: {
			status: HttpStatus.OK,
			type: undefined,
		},
		route: {
			method: RequestMethod.POST,
			path: "auto-dto",
			type: EApiRouteType.CREATE,
		},
	})
	public autoDto(@Body() body: Record<string, unknown>): Record<string, unknown> {
		return body;
	}

	@ApiBody({ description: "Manual request body", type: SwaggerRequestBodyDto })
	@ApiRouteCustom<SwaggerEntity>({
		dto: {
			[EApiDtoType.BODY]: SwaggerRequestBodyDto,
		},
		resource: {
			action: "swagger.manualBody",
			entity: SwaggerEntity,
		},
		response: {
			status: HttpStatus.OK,
			type: undefined,
		},
		route: {
			method: RequestMethod.POST,
			path: "manual-body",
		},
	})
	public manualBody(@Body() body: SwaggerRequestBodyDto): SwaggerRequestBodyDto {
		return body;
	}

	@ApiRouteCustom<SwaggerEntity>({
		dto: {
			body: {
				discriminator: {
					mapping: {
						email: SwaggerEmailRegistrationBodyDto,
						username: SwaggerUsernameRegistrationBodyDto,
					},
					propertyName: "channel",
					shouldKeepDiscriminatorProperty: true,
				},
				type: [SwaggerEmailRegistrationBodyDto, SwaggerUsernameRegistrationBodyDto],
			},
		},
		resource: {
			action: "swagger.discriminated",
			entity: SwaggerEntity,
		},
		response: {
			discriminator: {
				mapping: {
					session: SwaggerSessionResponseDto,
					verification: SwaggerVerificationResponseDto,
				},
				propertyName: "mode",
				shouldKeepDiscriminatorProperty: true,
			},
			headers: {
				"X-Discriminated-Response": {
					description: "Discriminated response marker.",
					schema: {
						type: "string",
					},
				},
			},
			status: HttpStatus.CREATED,
			type: [SwaggerVerificationResponseDto, SwaggerSessionResponseDto],
		},
		route: {
			method: RequestMethod.POST,
			path: "discriminated",
		},
	})
	public discriminated(@Body() body: SwaggerEmailRegistrationBodyDto | SwaggerUsernameRegistrationBodyDto): SwaggerSessionResponseDto | SwaggerVerificationResponseDto {
		return "email" in body
			? {
					mode: "verification",
					verificationToken: body.email,
				}
			: {
					mode: "session",
					sessionToken: body.username,
				};
	}

	@ApiRouteCustom<SwaggerEntity>(createStreamRouteOptions("stream", ["text/event-stream"], SwaggerSessionResponseDto))
	public stream(): SwaggerSessionResponseDto {
		return { mode: "session", sessionToken: "token" };
	}

	@ApiRouteCustom<SwaggerEntity>(createStreamRouteOptions("stream-json", undefined, SwaggerSessionResponseDto))
	public streamJson(): SwaggerSessionResponseDto {
		return { mode: "session", sessionToken: "token" };
	}

	@ApiRouteCustom<SwaggerEntity>(createStreamRouteOptions("stream-untyped", ["text/event-stream", "application/x-ndjson"], undefined))
	public streamUntyped(): string {
		return "";
	}

	@ApiRouteCustom<SwaggerEntity>(createStreamRouteOptions("stream-created", ["text/event-stream"], SwaggerSessionResponseDto, HttpStatus.CREATED, RequestMethod.POST))
	public streamCreated(): SwaggerSessionResponseDto {
		return { mode: "session", sessionToken: "token" };
	}

	@ApiRouteCustom<SwaggerEntity>(createStreamRouteOptions("stream-no-content", ["text/event-stream"], undefined, HttpStatus.NO_CONTENT, RequestMethod.POST))
	public streamNoContent(): void {
		return undefined;
	}

	@ApiRouteCustom<SwaggerEntity>(createStreamRouteOptions("stream-string", ["text/event-stream"], String))
	public streamString(): string {
		return "";
	}

	@ApiRouteCustom<SwaggerEntity>(createStreamRouteOptions("stream-string-json", undefined, String))
	public streamStringJson(): string {
		return "";
	}

	@ApiRouteCustom<SwaggerEntity>({
		documentation: {
			response: {
				mediaTypes: ["application/vnd.casino+json", "text/plain"],
				statuses: [
					{ description: "Execution accepted", status: HttpStatus.ACCEPTED, type: SwaggerExecutionPendingDto },
					{ description: "Execution redirected", status: HttpStatus.NON_AUTHORITATIVE_INFORMATION, type: (): typeof SwaggerExecutionRedirectedDto => SwaggerExecutionRedirectedDto },
					{ description: "Execution progress", status: HttpStatus.PARTIAL_CONTENT, type: String },
					{ description: "Execution skipped", status: HttpStatus.NO_CONTENT },
					{ content: { "application/pdf": { schema: { format: "binary", type: "string" } } }, description: "Execution receipt", status: HttpStatus.CREATED },
					{ description: "Execution unknown", status: HttpStatus.NOT_FOUND },
				],
			},
		},
		resource: {
			action: "swagger.execute",
			entity: SwaggerEntity,
		},
		response: {
			status: HttpStatus.OK,
			type: SwaggerSessionResponseDto,
		},
		route: {
			method: RequestMethod.POST,
			path: "execute",
		},
	})
	public execute(): SwaggerSessionResponseDto {
		return { mode: "session", sessionToken: "token" };
	}

	@ApiRouteCustom<SwaggerEntity>({
		dto: {
			[EApiDtoType.BODY]: SwaggerNestedDiscriminatorBodyDto,
		},
		resource: {
			action: "swagger.nestedDiscriminated",
			entity: SwaggerEntity,
		},
		response: {
			status: HttpStatus.OK,
			type: undefined,
		},
		route: {
			method: RequestMethod.POST,
			path: "nested-discriminated",
		},
	})
	public nestedDiscriminated(@Body() body: SwaggerNestedDiscriminatorBodyDto): SwaggerNestedDiscriminatorBodyDto {
		return body;
	}
}

@Module({
	controllers: [SwaggerDocumentationController, SwaggerGeneratedDefaultController, SwaggerGeneratedOverrideController],
	imports: [ApiAuthorizationModule],
})
class SwaggerDocumentationModule {}

describe("Swagger request DTO documentation (E2E)", () => {
	let app: INestApplication | undefined;
	let document: OpenAPIObject;

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			imports: [SwaggerDocumentationModule],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await swaggerDataSource.initialize();
		await app.init();

		document = SwaggerModule.createDocument(
			app,
			new DocumentBuilder()
				.addBearerAuth(
					{
						bearerFormat: "JWT",
						scheme: "bearer",
						type: "http",
					},
					"userAccessToken",
				)
				.addCookieAuth("refreshToken", undefined, "userRefreshTokenCookie")
				.addApiKey(
					{
						in: "header",
						name: "x-csrf-token",
						type: "apiKey",
					},
					"userSessionCsrf",
				)
				.build(),
		);
	});

	afterAll(async () => {
		await app?.close();
		await swaggerDataSource.destroy();
	});

	it("reaches every component from a route", () => {
		expectEveryComponentToBeReachable(document);
	});

	it("documents request bodies for plain, ApiMethod, and ApiRouteCustom routes", () => {
		expect(getOperation("/swagger/plain").requestBody).toBeDefined();
		expect(getOperation("/swagger/method").requestBody).toBeDefined();

		const customRequestBody: unknown = getOperation("/swagger/custom/{id}").requestBody;

		expect(customRequestBody).toBeDefined();
		expect(JSON.stringify(customRequestBody)).toContain("#/components/schemas/SwaggerRequestBodyDto");
		expect(document.components?.schemas?.SwaggerRequestBodyDto).toBeDefined();
		expect(document.components?.schemas?.SwaggerRegistrationPayloadDto).toBeDefined();
	});

	it("documents configured query and parameter DTOs for ApiRouteCustom", () => {
		const parameters = getOperation("/swagger/custom/{id}").parameters ?? [];

		expect(parameters).toEqual(expect.arrayContaining([expect.objectContaining({ in: "path", name: "id" }), expect.objectContaining({ in: "query", name: "filter" })]));
	});

	it("documents custom route response headers and grouped security requirements", () => {
		const operation = getOperation("/swagger/custom/{id}");
		const response = operation.responses?.["200"] as { headers?: unknown } | undefined;

		expect(response?.headers).toEqual({
			"X-Request-Id": {
				description: "Request correlation id.",
				schema: {
					type: "string",
				},
			},
		});
		expect(operation.security).toEqual([
			{
				userRefreshTokenCookie: [],
				userSessionCsrf: [],
			},
		]);
	});

	it("documents generated autoDto request bodies for ApiRouteCustom", () => {
		const autoDtoRequestBody: unknown = getOperation("/swagger/auto-dto").requestBody;
		const createBodySchema = document.components?.schemas?.SwaggerDocumentationAutoDtoBodyDTO as { properties?: Record<string, unknown> } | undefined;

		expect(autoDtoRequestBody).toBeDefined();
		expect(JSON.stringify(autoDtoRequestBody)).toContain("#/components/schemas/SwaggerDocumentationAutoDtoBodyDTO");
		expect(createBodySchema?.properties).toHaveProperty("name");
		expect(createBodySchema?.properties).not.toHaveProperty("internalReference");
	});

	it("omits globally hidden properties from generated response schemas despite local route enables", () => {
		for (const controllerName of ["SwaggerGeneratedDefaultControllerBase", "SwaggerGeneratedOverrideControllerBase"]) {
			const getResponseSchema = document.components?.schemas?.[`${controllerName}GetResponseDTO`] as { properties?: Record<string, unknown> } | undefined;

			expect(getResponseSchema?.properties).toHaveProperty("name");
			expect(getResponseSchema?.properties).not.toHaveProperty("internalReference");
		}
	});

	it("coexists with manual Swagger body decorators on ApiRouteCustom", () => {
		const manualRequestBody = getOperation("/swagger/manual-body").requestBody;

		expect(manualRequestBody).toEqual(
			expect.objectContaining({
				description: "Manual request body",
			}),
		);
		expect(JSON.stringify(manualRequestBody)).toContain("#/components/schemas/SwaggerRequestBodyDto");
	});

	it("documents discriminated custom route request bodies and responses", () => {
		const operation = getOperation("/swagger/discriminated");
		const requestBody = operation.requestBody;
		const response = operation.responses?.["201"];

		expect(JSON.stringify(requestBody)).toContain("oneOf");
		expect(JSON.stringify(requestBody)).toContain("channel");
		expect(JSON.stringify(requestBody)).toContain("#/components/schemas/SwaggerEmailRegistrationBodyDto");
		expect(JSON.stringify(requestBody)).toContain("#/components/schemas/SwaggerUsernameRegistrationBodyDto");
		expect(JSON.stringify(response)).toContain("oneOf");
		expect(JSON.stringify(response)).toContain("mode");
		expect(JSON.stringify(response)).toContain("#/components/schemas/SwaggerVerificationResponseDto");
		expect(JSON.stringify(response)).toContain("#/components/schemas/SwaggerSessionResponseDto");
		expect(document.components?.schemas?.SwaggerEmailRegistrationBodyDto).toBeDefined();
		expect(document.components?.schemas?.SwaggerUsernameRegistrationBodyDto).toBeDefined();
		expect(document.components?.schemas?.SwaggerVerificationResponseDto).toBeDefined();
		expect(document.components?.schemas?.SwaggerSessionResponseDto).toBeDefined();
	});

	it("documents discriminated custom route response headers", () => {
		const response = getOperation("/swagger/discriminated").responses?.["201"] as { headers?: unknown } | undefined;

		expect(response?.headers).toEqual({
			"X-Discriminated-Response": {
				description: "Discriminated response marker.",
				schema: {
					type: "string",
				},
			},
		});
	});

	it("registers nested ApiPropertyObject discriminator variants for custom route body DTOs", () => {
		const operation = getOperation("/swagger/nested-discriminated");
		const requestBody = operation.requestBody;
		const parentSchema = document.components?.schemas?.SwaggerNestedDiscriminatorBodyDto as { properties?: { payload?: { discriminator?: unknown; oneOf?: Array<unknown> } } } | undefined;

		expect(JSON.stringify(requestBody)).toContain("#/components/schemas/SwaggerNestedDiscriminatorBodyDto");
		expect(document.components?.schemas?.SwaggerNestedDiscriminatorBodyDto).toBeDefined();
		expect(document.components?.schemas?.SwaggerNestedEmailPayloadDto).toBeDefined();
		expect(document.components?.schemas?.SwaggerNestedPhonePayloadDto).toBeDefined();
		expect(parentSchema?.properties?.payload?.oneOf).toEqual([{ $ref: "#/components/schemas/SwaggerNestedEmailPayloadDto" }, { $ref: "#/components/schemas/SwaggerNestedPhonePayloadDto" }]);
		expect(parentSchema?.properties?.payload?.discriminator).toEqual({
			mapping: {
				email: "#/components/schemas/SwaggerNestedEmailPayloadDto",
				phone: "#/components/schemas/SwaggerNestedPhonePayloadDto",
			},
			propertyName: "channel",
		});
	});

	it("states every keyword of one value at the items of an array", () => {
		expectEveryArrayKeywordAtItsPlace(document);
	});

	it("documents configured response media types on the success response only, and every error response as JSON", () => {
		const streamResponses: Record<string, unknown> = getOperation("/swagger/stream", "get").responses as Record<string, unknown>;
		const jsonResponses: Record<string, unknown> = getOperation("/swagger/stream-json", "get").responses as Record<string, unknown>;
		const untypedResponses: Record<string, unknown> = getOperation("/swagger/stream-untyped", "get").responses as Record<string, unknown>;
		const errorStatuses: Array<string> = ["400", "401", "403", "404", "413", "415", "429", "500"];

		expect(streamResponses["200"]).toEqual({ content: { "text/event-stream": { schema: { $ref: "#/components/schemas/SwaggerSessionResponseDto" } } }, description: "Success" });
		expect(untypedResponses["200"]).toEqual({ content: { "application/x-ndjson": {}, "text/event-stream": {} }, description: "Success" });
		expect(jsonResponses["200"]).toEqual({ content: { "application/json": { schema: { $ref: "#/components/schemas/SwaggerSessionResponseDto" } } }, description: "Success" });

		for (const responses of [streamResponses, untypedResponses, jsonResponses]) {
			expect(Object.keys(responses).toSorted()).toEqual(["200", ...errorStatuses]);

			for (const status of errorStatuses) {
				expect(responses[status], status).toEqual({ content: { "application/json": { schema: { $ref: expect.stringMatching(/^#\/components\/schemas\/Exception/u) } } }, description: expect.any(String) });
				expect(responses[status], status).toEqual(jsonResponses[status]);
			}
		}
	});

	it("documents configured response media types on created, no-content and built-in success responses", () => {
		const createdResponses: Record<string, unknown> = getOperation("/swagger/stream-created", "post").responses as Record<string, unknown>;
		const noContentResponses: Record<string, unknown> = getOperation("/swagger/stream-no-content", "post").responses as Record<string, unknown>;
		const stringResponses: Record<string, unknown> = getOperation("/swagger/stream-string", "get").responses as Record<string, unknown>;
		const stringJsonResponses: Record<string, unknown> = getOperation("/swagger/stream-string-json", "get").responses as Record<string, unknown>;

		expect(createdResponses["201"]).toEqual({ content: { "text/event-stream": { schema: { $ref: "#/components/schemas/SwaggerSessionResponseDto" } } }, description: "Success" });
		// A 204 response has no body, so it documents no content under any media type.
		expect(noContentResponses["204"]).toEqual({ description: "Success" });
		// A built-in type stays an inline schema, as without media types, and registers no component of its own.
		expect(stringResponses["200"]).toEqual({ content: { "text/event-stream": { schema: { type: "string" } } }, description: "Success" });
		expect(stringJsonResponses["200"]).toEqual({ content: { "application/json": { schema: { type: "string" } } }, description: "Success" });
		expect(document.components?.schemas).not.toHaveProperty("String");

		for (const responses of [createdResponses, noContentResponses, stringResponses, stringJsonResponses]) {
			const errorStatuses: Array<string> = Object.keys(responses).filter((status: string): boolean => Number(status) >= HttpStatus.BAD_REQUEST);

			expect(errorStatuses).toContain("404");

			for (const status of errorStatuses) {
				expect(responses[status], status).toEqual({ content: { "application/json": { schema: { $ref: expect.stringMatching(/^#\/components\/schemas\/Exception/u) } } }, description: expect.any(String) });
			}
		}
	});

	it("documents every other 2xx response of a route under its configured media types, a 204 without content, and own content as declared", () => {
		const responses: Record<string, unknown> = getOperation("/swagger/execute").responses as Record<string, unknown>;

		expect(responses["200"]).toEqual({
			content: {
				"application/vnd.casino+json": { schema: { $ref: "#/components/schemas/SwaggerSessionResponseDto" } },
				"text/plain": { schema: { $ref: "#/components/schemas/SwaggerSessionResponseDto" } },
			},
			description: "Success",
		});
		expect(responses["202"]).toEqual({
			content: {
				"application/vnd.casino+json": { schema: { $ref: "#/components/schemas/SwaggerExecutionPendingDto" } },
				"text/plain": { schema: { $ref: "#/components/schemas/SwaggerExecutionPendingDto" } },
			},
			description: "Execution accepted",
		});
		// A lazy type resolves to its class, which the document registers as a component.
		expect(responses["203"]).toEqual({
			content: {
				"application/vnd.casino+json": { schema: { $ref: "#/components/schemas/SwaggerExecutionRedirectedDto" } },
				"text/plain": { schema: { $ref: "#/components/schemas/SwaggerExecutionRedirectedDto" } },
			},
			description: "Execution redirected",
		});
		expect(document.components?.schemas).toHaveProperty("SwaggerExecutionRedirectedDto");
		expect(responses["206"]).toEqual({ content: { "application/vnd.casino+json": { schema: { type: "string" } }, "text/plain": { schema: { type: "string" } } }, description: "Execution progress" });
		expect(responses["204"]).toEqual({ description: "Execution skipped" });
		expect(responses["201"]).toEqual({ content: { "application/pdf": { schema: { format: "binary", type: "string" } } }, description: "Execution receipt" });
		expect(responses["404"]).toEqual({ description: "Execution unknown" });
		expect(document.components?.schemas).toHaveProperty("SwaggerExecutionPendingDto");

		for (const status of Object.keys(responses).filter((key: string): boolean => Number(key) >= HttpStatus.BAD_REQUEST && key !== "404")) {
			expect(responses[status], status).toEqual({ content: { "application/json": { schema: { $ref: expect.stringMatching(/^#\/components\/schemas\/Exception/u) } } }, description: expect.any(String) });
		}
	});

	it("fails at startup when a documented 2xx response declares a standardSchema under the route media types", () => {
		expect(() => {
			@Controller("swagger-standard-schema")
			class SwaggerStandardSchemaController {
				@ApiRouteCustom<SwaggerEntity>({
					documentation: {
						response: {
							mediaTypes: ["text/plain"],
							statuses: [{ description: "Execution accepted", standardSchema: { "~standard": { validate: (): object => ({}), vendor: "test", version: 1 } } as never, status: HttpStatus.ACCEPTED }],
						},
					},
					resource: { action: "swagger.standardSchema", entity: SwaggerEntity },
					response: { status: HttpStatus.OK, type: SwaggerSessionResponseDto },
					route: { method: RequestMethod.POST, path: "execute" },
				})
				public execute(): SwaggerSessionResponseDto {
					return { mode: "session", sessionToken: "token" };
				}
			}

			return SwaggerStandardSchemaController;
		}).toThrow("ApiMethod error: Route SwaggerStandardSchemaController.execute documents a 202 response with a standardSchema, which Swagger documents only as application/json, while documentation.response.mediaTypes sets text/plain: give the entry a type or a schema, or replace the standardSchema with its own content");
	});

	it("fails at startup when a documented response declares a standardSchema next to its own content, which Swagger would rebuild from the standardSchema", () => {
		expect(() => {
			@Controller("swagger-standard-schema-content")
			class SwaggerStandardSchemaContentController {
				@ApiRouteCustom<SwaggerEntity>({
					documentation: {
						response: {
							statuses: [
								{
									content: { "application/problem+json": { schema: { properties: { title: { type: "string" } }, type: "object" } } },
									description: "Execution conflict",
									standardSchema: { "~standard": { validate: (): object => ({}), vendor: "test", version: 1 } } as never,
									status: HttpStatus.CONFLICT,
								},
							],
						},
					},
					resource: { action: "swagger.standardSchemaContent", entity: SwaggerEntity },
					response: { status: HttpStatus.OK, type: SwaggerSessionResponseDto },
					route: { method: RequestMethod.POST, path: "execute" },
				})
				public execute(): SwaggerSessionResponseDto {
					return { mode: "session", sessionToken: "token" };
				}
			}

			return SwaggerStandardSchemaContentController;
		}).toThrow("ApiMethod error: Route SwaggerStandardSchemaContentController.execute documents a 409 response with both a standardSchema and its own content, and Swagger rebuilds that response from the standardSchema under the route media types (application/json unless @ApiProduces sets others), dropping the content: remove the standardSchema and keep the content, or remove the content");
	});

	it("generates pluralized documentation for generated CRUD routes", () => {
		expectGeneratedDocumentation(getOperation("/swagger-generated-default"), "Create `SwaggerAutoDtoResource`", "Creates a new `SwaggerAutoDtoResource` resource.");
		expectGeneratedDocumentation(getOperation("/swagger-generated-default/{id}", "delete"), "Delete `SwaggerAutoDtoResource`", "Deletes an existing `SwaggerAutoDtoResource` resource.");
		expectGeneratedDocumentation(getOperation("/swagger-generated-default/{id}", "get"), "Get `SwaggerAutoDtoResource`", "Returns a single `SwaggerAutoDtoResource` resource by its identifier.");
		expectGeneratedDocumentation(getOperation("/swagger-generated-default", "get"), "List `SwaggerAutoDtoResources`", "Returns a paginated list of `SwaggerAutoDtoResources` resources.");
		expectGeneratedDocumentation(getOperation("/swagger-generated-default/{id}", "patch"), "Partially update `SwaggerAutoDtoResource`", "Partially updates an existing `SwaggerAutoDtoResource` resource.");
		expectGeneratedDocumentation(getOperation("/swagger-generated-default/{id}", "put"), "Update `SwaggerAutoDtoResource`", "Replaces an existing `SwaggerAutoDtoResource` resource.");
	});

	it("declares the correlation contract fields on every documented error response of generated routes", () => {
		const detailsSchemaNames: ReadonlySet<string> = new Set<string>(["ExceptionBadRequestDTO", "ExceptionConflictDTO", "ExceptionWriteBadRequestDTO"]);
		const errorSchemaNames: Set<string> = new Set<string>();

		for (const pathItem of Object.values(document.paths)) {
			for (const method of ["delete", "get", "patch", "post", "put"] as Array<TSwaggerMethod>) {
				for (const [status, response] of Object.entries(pathItem[method]?.responses ?? {})) {
					const reference: string | undefined = (response as { content?: Record<string, { schema?: { $ref?: string } }> }).content?.["application/json"]?.schema?.$ref;

					if (Number(status) >= HttpStatus.BAD_REQUEST && reference?.startsWith("#/components/schemas/Exception")) {
						errorSchemaNames.add(reference.replace("#/components/schemas/", ""));
					}
				}
			}
		}

		expect(errorSchemaNames.size).toBeGreaterThan(0);

		for (const name of errorSchemaNames) {
			const schema: { properties?: Record<string, unknown>; required?: Array<string> } = document.components?.schemas?.[name] as { properties?: Record<string, unknown>; required?: Array<string> };

			expect(Object.keys(schema.properties ?? {}).toSorted(), name).toEqual(detailsSchemaNames.has(name) ? ["correlationID", "details", "error", "message", "statusCode", "timestamp"] : ["correlationID", "error", "message", "statusCode", "timestamp"]);
			expect(schema.required?.toSorted(), name).toEqual(["message", "statusCode"]);
		}
	});

	it("declares correlationID as the string a client ID may be, not a UUID", () => {
		const errorSchemas: Array<[string, { properties?: Record<string, Record<string, unknown>> }]> = Object.entries(document.components?.schemas ?? {}).filter(([, schema]: [string, unknown]) => (schema as { properties?: Record<string, unknown> }).properties?.correlationID !== undefined) as Array<[string, { properties?: Record<string, Record<string, unknown>> }]>;

		expect(errorSchemas.length).toBeGreaterThan(0);

		for (const [name, schema] of errorSchemas) {
			const property: Record<string, unknown> = schema.properties?.correlationID as Record<string, unknown>;
			const pattern: RegExp = new RegExp(property.pattern as string, "u");

			expect(property, name).toEqual(expect.objectContaining({ maxLength: 128, minLength: 1, pattern: "^[A-Za-z0-9_.:-]{1,128}$", type: "string" }));
			expect(property.format, name).toBeUndefined();
			expect(pattern.test("abc"), name).toBe(true);
			expect(pattern.test("é"), name).toBe(false);
			expect(pattern.test("a".repeat(129)), name).toBe(false);
		}
	});

	it("documents generated route response headers and security requirements", () => {
		const createOperation = getOperation("/swagger-generated-default");
		const deleteOperation = getOperation("/swagger-generated-default/{id}", "delete");
		const deleteResponse = deleteOperation.responses?.["204"] as { headers?: unknown } | undefined;

		expect(createOperation.security).toEqual([
			{
				userAccessToken: [],
			},
		]);
		expect(deleteResponse?.headers).toEqual({
			"Set-Cookie": {
				description: "Clears refresh token cookie.",
				schema: {
					type: "string",
				},
			},
		});
	});

	it("allows generated route documentation overrides", () => {
		const listOperation = getOperation("/swagger-generated-override", "get");

		expect(listOperation.summary).toBe("Custom generated list summary");
		expect(listOperation.description).toBe("Custom generated list description");
		expect(listOperation.operationId).toBe("customGeneratedList");
	});

	it("merges partial generated route documentation overrides", () => {
		const operation = getOperation("/swagger-generated-override/{id}", "get");

		expect(operation.summary).toBe("Get `SwaggerAutoDtoResource`");
		expect(operation.description).toBe("Custom generated get description");
		expect(operation.operationId).toBe("SwaggerGeneratedOverrideControllerBase_get");
	});

	function getOperation(path: string, method: TSwaggerMethod = "post"): TSwaggerOperation {
		const operation: TSwaggerOperation | undefined = document.paths[path]?.[method] as TSwaggerOperation | undefined;

		expect(operation).toBeDefined();

		return operation as TSwaggerOperation;
	}

	function expectGeneratedDocumentation(operation: TSwaggerOperation, summary: string, description: string): void {
		expect(operation.summary).toBe(summary);
		expect(operation.description).toBe(description);
		expect(operation.operationId).toEqual(expect.any(String));
	}
});
