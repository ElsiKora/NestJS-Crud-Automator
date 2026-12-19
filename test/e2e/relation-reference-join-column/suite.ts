import type { INestApplication } from "@nestjs/common";
import type { DataSourceOptions, Logger } from "typeorm";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { TypeOrmModule } from "@nestjs/typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule, EApiControllerRelationReferenceShape } from "../../../src/index";
import { createRelationReferenceSchemaChecker, type IRelationReferenceSchemaChecker } from "../relation-reference-dto";

import { E2E_JOIN_REFERENCE_CASES, E2E_JOIN_REFERENCE_CONTROLLERS, type IE2eJoinReferenceCase } from "./controller";
import { E2eJoinReferenceAssetEntity, E2eJoinReferenceImageEntity, E2eJoinReferencePairEntity, E2eJoinReferenceRowEntity, E2eJoinReferenceTargetEntity, E2eJoinReferenceVideoEntity } from "./entity";
import { E2eJoinReferenceRowService } from "./service";

const DANGLING_TARGET_ID: string = "22222222-2222-4222-8222-222222222222";
const IMAGE_ID: string = "33333333-3333-4333-8333-333333333331";
const VIDEO_ID: string = "33333333-3333-4333-8333-333333333332";
const LIVE_TARGET_ID: string = "11111111-1111-4111-8111-111111111111";
const ROW_DANGLING: string = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const ROW_LIVE: string = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ROW_NULL: string = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";

interface IE2eJoinReferenceSuiteOptions {
	createDataSourceOptions: () => Promise<DataSourceOptions>;
	stop?: () => Promise<void>;
}

interface IE2eJoinReferenceExpectation {
	dangling: unknown;
	isJoined: boolean;
	live: unknown;
	table: string;
}

type TWireRow = Record<string, unknown> & { id: string };

/**
 * Tells what a case answers for each row, and whether its read joins the related table.
 * @param {IE2eJoinReferenceCase} entry - The case.
 * @returns {IE2eJoinReferenceExpectation} The expected references and join.
 */
function expectationOf(entry: IE2eJoinReferenceCase): IE2eJoinReferenceExpectation {
	const wrap = (value: string): unknown => (entry.shape === EApiControllerRelationReferenceShape.SCALAR ? value : { [entry.key]: value });

	if (entry.relation === "image") {
		// A target in a single-table hierarchy keeps its join, so the reference is what the join reads. TypeORM joins a subtype
		// on the key alone, so a key naming a row of another subtype reads that key.
		return { dangling: wrap(VIDEO_ID), isJoined: true, live: wrap(IMAGE_ID), table: "e2e_join_reference_assets" };
	}

	if (entry.relation === "pair") {
		return { dangling: { code: "gone-pair", region: "eu" }, isJoined: false, live: { code: "live-pair", region: "eu" }, table: "e2e_join_reference_pairs" };
	}

	if (entry.key === "code") {
		// The join column references id, so a code reference needs the related row: a missing one reads null.
		return { dangling: null, isJoined: true, live: wrap("live-target"), table: "e2e_join_reference_targets" };
	}

	return { dangling: wrap(DANGLING_TARGET_ID), isJoined: false, live: wrap(LIVE_TARGET_ID), table: "e2e_join_reference_targets" };
}

/**
 * Registers the suite of response references read from join columns for one database.
 * @param {string} name - Database name used in the suite title.
 * @param {IE2eJoinReferenceSuiteOptions} options - Database options.
 */
export function describeJoinReferenceSuite(name: string, options: IE2eJoinReferenceSuiteOptions): void {
	describe(`Response relation references from join columns on ${name} (E2E)`, () => {
		const queries: Array<string> = [];
		let app: INestApplication | undefined;
		let fastify: { inject: (request: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };
		let schemas: IRelationReferenceSchemaChecker;

		const logger: Logger = {
			log: (): void => undefined,
			logMigration: (): void => undefined,
			logQuery: (query: string): void => {
				queries.push(query);
			},
			logQueryError: (): void => undefined,
			logQuerySlow: (): void => undefined,
			logSchemaBuild: (): void => undefined,
		};

		const inject = async (url: string): Promise<{ body: unknown; sql: Array<string> }> => {
			queries.length = 0;
			const response = await fastify.inject({ method: "GET", url });

			expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);

			return { body: response.json(), sql: [...queries] };
		};

		beforeAll(async () => {
			const moduleReference = await Test.createTestingModule({
				controllers: [...E2E_JOIN_REFERENCE_CONTROLLERS],
				imports: [
					TypeOrmModule.forRoot({
						...(await options.createDataSourceOptions()),
						dropSchema: true,
						entities: [E2eJoinReferenceAssetEntity, E2eJoinReferenceImageEntity, E2eJoinReferencePairEntity, E2eJoinReferenceRowEntity, E2eJoinReferenceTargetEntity, E2eJoinReferenceVideoEntity],
						logger,
						synchronize: true,
					} as DataSourceOptions),
					TypeOrmModule.forFeature([E2eJoinReferenceRowEntity]),
					ApiAuthorizationModule.forRoot(),
					ApiSubscriberModule,
				],
				providers: [E2eJoinReferenceRowService],
			}).compile();

			app = moduleReference.createNestApplication(new FastifyAdapter());
			await app.init();
			schemas = createRelationReferenceSchemaChecker(SwaggerModule.createDocument(app, new DocumentBuilder().build()));
			fastify = app.getHttpAdapter().getInstance();

			const { manager } = app.get(E2eJoinReferenceRowService).repository;

			await manager.save(E2eJoinReferenceTargetEntity, { code: "live-target", id: LIVE_TARGET_ID });
			await manager.save(E2eJoinReferencePairEntity, { code: "live-pair", region: "eu" });
			await manager.save(E2eJoinReferenceImageEntity, { id: IMAGE_ID });
			await manager.save(E2eJoinReferenceVideoEntity, { id: VIDEO_ID });
			await manager.save(E2eJoinReferenceRowEntity, [
				{ id: ROW_LIVE, image: { id: IMAGE_ID }, pair: { code: "live-pair", region: "eu" }, rank: 1, target: { id: LIVE_TARGET_ID } },
				{ id: ROW_NULL, image: null, pair: null, rank: 2, target: null },
				{ id: ROW_DANGLING, image: { id: VIDEO_ID }, pair: { code: "gone-pair", region: "eu" }, rank: 3, target: { id: DANGLING_TARGET_ID } },
			] as Array<Partial<E2eJoinReferenceRowEntity>>);
		}, 120_000);

		afterAll(async () => {
			await app?.close();
			await options.stop?.();
		});

		describe.each(E2E_JOIN_REFERENCE_CASES)("$relation $shape on $key", (entry: IE2eJoinReferenceCase) => {
			const expected: IE2eJoinReferenceExpectation = expectationOf(entry);

			it(`GET answers a live, a null and a dangling reference ${expected.isJoined ? "through a join" : "without a join"}`, async () => {
				const live = await inject(`/${entry.path}/${ROW_LIVE}`);
				const empty = await inject(`/${entry.path}/${ROW_NULL}`);
				const dangling = await inject(`/${entry.path}/${ROW_DANGLING}`);
				const schema = schemas.getResponseSchema(entry.path, false);

				expect((live.body as TWireRow)[entry.relation]).toEqual(expected.live);
				expect((empty.body as TWireRow)[entry.relation]).toBeNull();
				expect((dangling.body as TWireRow)[entry.relation]).toEqual(expected.dangling);

				for (const read of [live, empty, dangling]) {
					expect(
						read.sql.some((query: string): boolean => query.includes(expected.table)),
						read.sql.join("\n"),
					).toBe(expected.isJoined);
					schemas.expectWireMatchesSchema(schema, read.body, entry.path);
				}
			});

			it(`GET_LIST answers the same references ${expected.isJoined ? "through a join" : "without a join"}`, async () => {
				const list = await inject(`/${entry.path}?limit=10&page=1&orderBy=rank&orderDirection=asc`);
				const items: Array<TWireRow> = (list.body as { items: Array<TWireRow> }).items;

				expect(items.map((item: TWireRow): unknown => [item.id, item[entry.relation]])).toEqual([
					[ROW_LIVE, expected.live],
					[ROW_NULL, null],
					[ROW_DANGLING, expected.dangling],
				]);
				expect(
					list.sql.some((query: string): boolean => query.includes(expected.table)),
					list.sql.join("\n"),
				).toBe(expected.isJoined);
				schemas.expectWireMatchesSchema(schemas.getResponseSchema(entry.path, true), list.body, `${entry.path} list`);
			});
		});
	});
}
