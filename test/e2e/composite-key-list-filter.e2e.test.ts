import "reflect-metadata";

import type { INestApplication, Type } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { Repository } from "typeorm";

import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { getRepositoryToken, InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType, EFilterOperation, EFilterOrderDirection } from "../../src/index";

const DISABLED = { generation: { isEnabled: false } } as const;

const describeText = (description: string): PropertyDecorator => ApiPropertyDescribe({ description, exampleValue: "eu", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^[a-z0-9]+$/", type: EApiPropertyDescribeType.STRING });

@Entity("composite_list_rows")
class CompositeListRowEntity {
	@PrimaryColumn({ type: "varchar" })
	@describeText("a")
	public a!: string;

	@PrimaryColumn({ type: "varchar" })
	@describeText("b")
	public b!: string;

	@Column({ type: "varchar" })
	@describeText("name")
	public name!: string;
}

@Injectable()
@ApiService({ entity: CompositeListRowEntity } as never)
class CompositeListRowService extends ApiServiceBase<CompositeListRowEntity> {
	@InjectRepository(CompositeListRowEntity)
	public readonly repository!: Repository<CompositeListRowEntity>;
}

const createController = (path: string, query: unknown): Type<unknown> => {
	class CompositeListController {
		@Inject(CompositeListRowService)
		public readonly service!: CompositeListRowService;
	}

	Object.defineProperty(CompositeListController, "name", { value: `${path}Controller` });

	return ApiController<CompositeListRowEntity>({
		entity: CompositeListRowEntity,
		name: path,
		path,
		routes: {
			[EApiRouteType.CREATE]: DISABLED,
			[EApiRouteType.DELETE]: DISABLED,
			[EApiRouteType.GET]: DISABLED,
			[EApiRouteType.GET_LIST]: query === undefined ? {} : { request: { [EApiControllerRequestTarget.QUERY]: query } },
			[EApiRouteType.PARTIAL_UPDATE]: DISABLED,
			[EApiRouteType.UPDATE]: DISABLED,
		},
	} as never)(CompositeListController) as Type<unknown>;
};

const ORDER = {
	fields: {},
	tieBreakers: [
		{ direction: EFilterOrderDirection.ASC, field: "a" },
		{ direction: EFilterOrderDirection.ASC, field: "b" },
	],
	unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
};

describe("GET_LIST filters on the columns of a composite primary key (E2E)", () => {
	let app: INestApplication | undefined;
	let document: OpenAPIObject;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [
				createController("compositeLegacy", undefined),
				createController("compositeInherit", { filter: { fields: {}, unlistedFields: EApiControllerGetListQueryUnlistedFields.INHERIT }, order: ORDER }),
				createController("compositeReject", { filter: { fields: { a: { allowedOperations: [EFilterOperation.EQ, EFilterOperation.IN], isEnabled: true, maxValues: 5 }, b: { allowedOperations: [EFilterOperation.EQ], isEnabled: true } }, unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT }, order: ORDER }),
			],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", dropSchema: true, entities: [CompositeListRowEntity], synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([CompositeListRowEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [CompositeListRowService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
		fastify = app.getHttpAdapter().getInstance();

		await app.get<Repository<CompositeListRowEntity>>(getRepositoryToken(CompositeListRowEntity)).save([
			{ a: "eu", b: "one", name: "first" },
			{ a: "eu", b: "two", name: "second" },
			{ a: "us", b: "one", name: "third" },
		]);
	});

	afterAll(async () => {
		await app?.close();
	});

	const list = async (path: string, query: string): Promise<{ body: unknown; statusCode: number }> => {
		const response = await fastify.inject({ method: "GET", url: `/${path}?limit=10&page=1&${query}` });

		return { body: response.json(), statusCode: response.statusCode };
	};

	const names = (body: unknown): Array<string> => (body as { items: Array<{ name: string }> }).items.map(({ name }: { name: string }): string => name).toSorted();

	it.each(["compositeInherit", "compositeReject"])("filters %s by each key column", async (path: string) => {
		const byA = await list(path, "a[operator]=eq&a[value]=eu");
		const byB = await list(path, "b[operator]=eq&b[value]=one");
		const byBoth = await list(path, "a[operator]=eq&a[value]=us&b[operator]=eq&b[value]=one");

		expect(byA.statusCode, JSON.stringify(byA.body)).toBe(HttpStatus.OK);
		expect(names(byA.body)).toEqual(["first", "second"]);
		expect(names(byB.body)).toEqual(["first", "third"]);
		expect(names(byBoth.body)).toEqual(["third"]);
	});

	it("publishes the key columns as filters of a typed plan", () => {
		for (const path of ["compositeInherit", "compositeReject"]) {
			const parameters: Array<string> = ((document.paths[`/${path}`]?.get?.parameters ?? []) as Array<{ name: string }>).map(({ name }: { name: string }): string => name);

			expect(parameters, path).toEqual(expect.arrayContaining(["a", "b"]));
		}
	});

	it("answers a route without a typed filter as it answers its root primary key: the key columns are no filters there", async () => {
		const byA = await list("compositeLegacy", "a[operator]=eq&a[value]=eu");
		const parameters: Array<string> = ((document.paths["/compositeLegacy"]?.get?.parameters ?? []) as Array<{ name: string }>).map(({ name }: { name: string }): string => name);

		expect(byA.statusCode).toBe(HttpStatus.BAD_REQUEST);
		expect(JSON.stringify(byA.body)).toContain("property a[operator] should not exist");
		// The other columns are filters there, in the legacy query form.
		expect(parameters.filter((name: string): boolean => /^[ab]\b/.test(name))).toEqual([]);
		expect(parameters.some((name: string): boolean => name.startsWith("name"))).toBe(true);
	});
});
