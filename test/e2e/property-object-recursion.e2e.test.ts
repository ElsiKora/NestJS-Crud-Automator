import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";

import { HttpStatus, ValidationPipe } from "@nestjs/common";
import { APP_PIPE } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";

import { expectEveryReferenceToResolve } from "./expect-every-reference-to-resolve";
import { E2eRecursionController, E2eRecursionEchoController, E2eRecursionRuleController, E2eRecursionSubController } from "./property-object-recursion";

describe("recursive polymorphic object properties (E2E)", () => {
	let app: INestApplication | undefined;
	let document: OpenAPIObject;
	let fastify: { inject: (options: { method: string; payload?: unknown; url: string }) => Promise<{ json: () => { depth?: number; message?: unknown }; statusCode: number }> };

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({ controllers: [E2eRecursionController, E2eRecursionEchoController, E2eRecursionRuleController], imports: [ApiAuthorizationModule.forRoot(), ApiSubscriberModule], providers: [{ provide: APP_PIPE, useValue: new ValidationPipe({ forbidNonWhitelisted: true, transform: true, whitelist: true }) }] }).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		fastify = app.getHttpAdapter().getInstance();
		await (fastify as unknown as { ready: () => Promise<void> }).ready();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
	});

	afterAll(async () => {
		await app?.close();
	});

	it("resolves every component reference", () => {
		expectEveryReferenceToResolve(document);
	});

	it("documents a DTO that lists itself as a reference to its own component", () => {
		expect(document.components?.schemas?.E2eRecursionGroupDTO).toMatchObject({
			properties: {
				conditions: {
					discriminator: { mapping: { condition: "#/components/schemas/E2eRecursionConditionDTO", group: "#/components/schemas/E2eRecursionGroupDTO" }, propertyName: "kind" },
					items: { oneOf: [{ $ref: "#/components/schemas/E2eRecursionConditionDTO" }, { $ref: "#/components/schemas/E2eRecursionGroupDTO" }] },
					type: "array",
				},
			},
		});
		expect(document.components?.schemas?.E2eRecursionNodeDTO).toMatchObject({
			properties: { children: { discriminator: { mapping: { node: "#/components/schemas/E2eRecursionNodeDTO" }, propertyName: "kind" }, items: { oneOf: [{ $ref: "#/components/schemas/E2eRecursionNodeDTO" }] }, type: "array" } },
		});
	});

	it("documents the request body and the response of a route as the recursive component", () => {
		expect(JSON.stringify(document.paths["/recursion-echo"]?.post?.requestBody)).toContain('"#/components/schemas/E2eRecursionGroupDTO"');
		expect(JSON.stringify(document.paths["/recursion/group"]?.get)).toContain('"#/components/schemas/E2eRecursionGroupDTO"');
		expect(JSON.stringify(document.paths["/recursion/node"]?.get)).toContain('"#/components/schemas/E2eRecursionNodeDTO"');
	});

	it("validates a group nested in a group nested in a group", async () => {
		const response = await fastify.inject({
			method: "POST",
			payload: {
				conditions: [
					{ field: "name", kind: "condition" },
					{ conditions: [{ conditions: [], kind: "group" }], kind: "group" },
				],
				kind: "group",
			},
			url: "/recursion-echo",
		});

		expect(response.statusCode).toBe(HttpStatus.OK);
		expect(response.json()).toEqual({ depth: 3 });
	});

	it("rejects an invalid condition deep in the nested groups", async () => {
		const response = await fastify.inject({ method: "POST", payload: { conditions: [{ conditions: [{ field: "", kind: "condition" }], kind: "group" }], kind: "group" }, url: "/recursion-echo" });

		expect(response.statusCode).toBe(HttpStatus.BAD_REQUEST);
	});

	it.each([
		["CREATE body", "E2eRecursionRuleCreateBody"],
		["CREATE response", "E2eRecursionRuleCreateResponse"],
		["GET response", "E2eRecursionRuleGetResponse"],
	])("documents the recursive DTO of a generated %s as a reference to its own contextual component", (_dto: string, prefix: string) => {
		expect(document.components?.schemas?.[`${prefix}DTO`]).toMatchObject({ properties: { condition: { allOf: [{ $ref: `#/components/schemas/${prefix}ConditionDTO` }] } } });
		expect(document.components?.schemas?.[`${prefix}ConditionDTO`]).toMatchObject({
			properties: {
				conditions: {
					discriminator: { mapping: { condition: `#/components/schemas/${prefix}ConditionConditionsConditionDTO`, group: `#/components/schemas/${prefix}ConditionDTO` }, propertyName: "kind" },
					items: { oneOf: [{ $ref: `#/components/schemas/${prefix}ConditionConditionsConditionDTO` }, { $ref: `#/components/schemas/${prefix}ConditionDTO` }] },
				},
			},
		});
	});
});

describe("a subclass of a recursive polymorphic DTO as the only route type (E2E)", () => {
	let app: INestApplication | undefined;
	let document: OpenAPIObject;

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({ controllers: [E2eRecursionSubController], imports: [ApiAuthorizationModule.forRoot(), ApiSubscriberModule] }).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
	});

	afterAll(async () => {
		await app?.close();
	});

	it("resolves every component reference", () => {
		expectEveryReferenceToResolve(document);
	});

	it("registers the parent the subclass references, as the request body and as the response", () => {
		expect(JSON.stringify(document.paths["/recursion-sub/body"]?.post?.requestBody)).toContain('"#/components/schemas/E2eRecursionSubGroupDTO"');
		expect(JSON.stringify(document.paths["/recursion-sub/response"]?.get?.responses)).toContain('"#/components/schemas/E2eRecursionSubGroupDTO"');
		expect(JSON.stringify(document.components?.schemas?.E2eRecursionSubGroupDTO)).toContain('"#/components/schemas/E2eRecursionGroupDTO"');
		expect(Object.keys(document.components?.schemas ?? {})).toEqual(expect.arrayContaining(["E2eRecursionConditionDTO", "E2eRecursionGroupDTO", "E2eRecursionSubGroupDTO"]));
	});
});
