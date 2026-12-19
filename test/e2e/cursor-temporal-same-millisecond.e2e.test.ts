import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule, EFilterOrderDirection } from "../../src/index";
import { createExactCursorController } from "./cursor-temporal-exact";
import { E2eCursorPairAccountEntity, E2eCursorPairEntryEntity, E2eCursorPairEntryService, E2eCursorPairLedgerEntity, E2eCursorPairLedgerService } from "./cursor-temporal-same-millisecond";

type TCursorItem = { createdAt: string; id: string; name: string };
type TCursorPage = { items: Array<TCursorItem>; nextCursor: null | string; previousCursor: null | string };
type TPairRow = { createdAt: string; id: string; name: string };

const ORIGINAL_TIMEZONE: string | undefined = process.env.TZ;
const PROCESS_TIMEZONE: string = "America/New_York";
const SESSION_TIMEZONE: string = "Asia/Kathmandu";
const ACCOUNT_ID: string = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const X_ID: string = "00000000-0000-4000-8000-000000000009";
const Y_ID: string = "00000000-0000-4000-8000-00000000000a";

// Core's A–F set plus two ids that each hold two rows of one millisecond, as now() fills them.
const ROWS: ReadonlyArray<TPairRow> = [
	{ createdAt: "2026-01-01T12:00:07.200900Z", id: Y_ID, name: "Y2" },
	{ createdAt: "2026-01-01T12:00:07.200100Z", id: Y_ID, name: "Y1" },
	{ createdAt: "2026-01-01T12:00:00.123900Z", id: "00000000-0000-4000-8000-000000000001", name: "A" },
	{ createdAt: "2026-01-01T12:00:00.123600Z", id: X_ID, name: "X2" },
	{ createdAt: "2026-01-01T12:00:00.123400Z", id: "00000000-0000-4000-8000-000000000003", name: "C" },
	{ createdAt: "2026-01-01T12:00:00.123400Z", id: "00000000-0000-4000-8000-000000000002", name: "B" },
	{ createdAt: "2026-01-01T12:00:00.123100Z", id: X_ID, name: "X1" },
	{ createdAt: "2026-01-01T12:00:00.123000Z", id: "00000000-0000-4000-8000-000000000004", name: "D" },
	{ createdAt: "2026-01-01T00:00:00.000200Z", id: "00000000-0000-4000-8000-000000000005", name: "E" },
	{ createdAt: "2025-12-31T23:59:59.999700Z", id: "00000000-0000-4000-8000-000000000006", name: "F" },
];
// ROWS in (createdAt DESC, id DESC) order.
const DESCENDING_NAMES: ReadonlyArray<string> = ROWS.map((row: TPairRow): string => row.name);

const DESCENDING: ReadonlyArray<{ direction: EFilterOrderDirection; field: string }> = [
	{ direction: EFilterOrderDirection.DESC, field: "createdAt" },
	{ direction: EFilterOrderDirection.DESC, field: "id" },
];
const ASCENDING: ReadonlyArray<{ direction: EFilterOrderDirection; field: string }> = [
	{ direction: EFilterOrderDirection.ASC, field: "createdAt" },
	{ direction: EFilterOrderDirection.ASC, field: "id" },
];

const chunk = (names: ReadonlyArray<string>, size: number): Array<Array<string>> => Array.from({ length: Math.ceil(names.length / size) }, (_value: unknown, index: number): Array<string> => names.slice(index * size, (index + 1) * size));

describe("generated CURSOR pagination over a (id, createdAt) key with several rows of one id in one millisecond (E2E)", () => {
	let app: INestApplication | undefined;
	let container: StartedPostgreSqlContainer;
	let dataSource: DataSource;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	const getPage = async (url: string): Promise<TCursorPage> => {
		const response = await fastify.inject({ method: "GET", url });

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);

		return response.json() as TCursorPage;
	};

	const toNames = (page: TCursorPage): Array<string> => page.items.map((item: TCursorItem): string => item.name);

	const expectWalk = async (path: string, limit: number, expected: ReadonlyArray<ReadonlyArray<string>>): Promise<void> => {
		const forward: Array<TCursorPage> = [await getPage(`${path}?limit=${limit}`)];

		while (forward.at(-1)?.nextCursor && forward.length < 20) {
			forward.push(await getPage(`${path}?limit=${limit}&after=${String(forward.at(-1)?.nextCursor)}`));
		}

		const backward: Array<TCursorPage> = [];
		let cursor: null | string | undefined = forward.at(-1)?.previousCursor;

		while (cursor && backward.length < 20) {
			const page: TCursorPage = await getPage(`${path}?limit=${limit}&before=${cursor}`);

			backward.push(page);
			cursor = page.previousCursor;
		}

		expect(forward.map((page: TCursorPage): Array<string> => toNames(page))).toEqual(expected);
		expect(forward[0]?.previousCursor).toBeNull();
		expect(forward.at(-1)?.nextCursor).toBeNull();
		expect(backward.map((page: TCursorPage): Array<string> => toNames(page))).toEqual(expected.slice(0, -1).toReversed());
		expect(backward.at(-1)?.previousCursor).toBeNull();
	};

	beforeAll(async () => {
		process.env.TZ = PROCESS_TIMEZONE;
		container = await new PostgreSqlContainer("postgres:17-alpine").start();
		const moduleReference = await Test.createTestingModule({
			controllers: [
				createExactCursorController({ entity: E2eCursorPairEntryEntity, path: "pair-entries", service: E2eCursorPairEntryService, tieBreakers: DESCENDING }),
				createExactCursorController({ entity: E2eCursorPairEntryEntity, path: "pair-entries-ascending", service: E2eCursorPairEntryService, tieBreakers: ASCENDING }),
				createExactCursorController({ entity: E2eCursorPairLedgerEntity, path: "pair-ledger", service: E2eCursorPairLedgerService, tieBreakers: DESCENDING }),
				createExactCursorController({ entity: E2eCursorPairLedgerEntity, path: "pair-ledger-ascending", service: E2eCursorPairLedgerService, tieBreakers: ASCENDING }),
			],
			imports: [
				TypeOrmModule.forRoot({
					dropSchema: true,
					entities: [E2eCursorPairAccountEntity, E2eCursorPairEntryEntity, E2eCursorPairLedgerEntity],
					extra: { options: `-c TimeZone=${SESSION_TIMEZONE}` },
					synchronize: true,
					type: "postgres",
					url: container.getConnectionUri(),
				}),
				TypeOrmModule.forFeature([E2eCursorPairEntryEntity, E2eCursorPairLedgerEntity]),
				ApiAuthorizationModule.forRoot(),
				ApiSubscriberModule,
			],
			providers: [E2eCursorPairEntryService, E2eCursorPairLedgerService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		dataSource = app.get<DataSource>(getDataSourceToken());
		fastify = app.getHttpAdapter().getInstance();

		await dataSource.query(`CREATE TABLE e2e_cursor_pair_ledger (id uuid NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(), "accountId" uuid NOT NULL, name varchar NOT NULL, PRIMARY KEY (id, "createdAt")) PARTITION BY RANGE ("createdAt")`);
		await dataSource.query(`CREATE TABLE e2e_cursor_pair_ledger_20251231 PARTITION OF e2e_cursor_pair_ledger FOR VALUES FROM ('2025-12-31 00:00:00+00') TO ('2026-01-01 00:00:00+00')`);
		await dataSource.query(`CREATE TABLE e2e_cursor_pair_ledger_20260101 PARTITION OF e2e_cursor_pair_ledger FOR VALUES FROM ('2026-01-01 00:00:00+00') TO ('2026-01-02 00:00:00+00')`);
		await dataSource.query(`INSERT INTO e2e_cursor_pair_accounts (id) VALUES ($1)`, [ACCOUNT_ID]);

		for (const { createdAt, id, name } of ROWS) {
			await dataSource.query(`INSERT INTO e2e_cursor_pair_entries (id, "createdAt", name) VALUES ($1, $2::timestamptz, $3)`, [id, createdAt, name]);
			await dataSource.query(`INSERT INTO e2e_cursor_pair_ledger (id, "createdAt", "accountId", name) VALUES ($1, $2::timestamptz, $3, $4)`, [id, createdAt, ACCOUNT_ID, name]);
		}
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await container?.stop();

		if (ORIGINAL_TIMEZONE === undefined) {
			delete process.env.TZ;
		} else {
			process.env.TZ = ORIGINAL_TIMEZONE;
		}
	});

	it("stores both rows of each id in one millisecond", async () => {
		const stored = (await dataSource.query(`SELECT name, to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt" FROM e2e_cursor_pair_ledger WHERE id IN ($1, $2) ORDER BY "createdAt" DESC`, [Y_ID, X_ID])) as Array<{ createdAt: string; name: string }>;

		expect(stored).toEqual(ROWS.filter((row: TPairRow): boolean => row.id === X_ID || row.id === Y_ID).map(({ createdAt, name }: TPairRow): { createdAt: string; name: string } => ({ createdAt, name })));
	});

	it.each([
		["a plain table", "/pair-entries", 1],
		["a plain table", "/pair-entries", 2],
		["a table partitioned by UTC day with an eager relation", "/pair-ledger", 1],
		["a table partitioned by UTC day with an eager relation", "/pair-ledger", 2],
	])("pages every row once in descending order on %s, %s, page size %i, forward and backward", async (_label, path, limit) => {
		await expectWalk(path, limit, chunk(DESCENDING_NAMES, limit));
	});

	it.each([
		["a plain table", "/pair-entries-ascending", 1],
		["a plain table", "/pair-entries-ascending", 2],
		["a table partitioned by UTC day with an eager relation", "/pair-ledger-ascending", 1],
		["a table partitioned by UTC day with an eager relation", "/pair-ledger-ascending", 2],
	])("pages every row once in ascending order on %s, %s, page size %i, forward and backward", async (_label, path, limit) => {
		// (createdAt ASC, id ASC) reverses the descending order, B and C included.
		await expectWalk(path, limit, chunk(DESCENDING_NAMES.toReversed(), limit));
	});

	it("serves both rows of one id in one window and publishes each by its millisecond", async () => {
		const page: TCursorPage = await getPage(`/pair-entries?limit=3`);

		expect(page.items).toEqual([
			{ createdAt: "2026-01-01T12:00:07.200Z", id: Y_ID, name: "Y2" },
			{ createdAt: "2026-01-01T12:00:07.200Z", id: Y_ID, name: "Y1" },
			{ createdAt: "2026-01-01T12:00:00.123Z", id: "00000000-0000-4000-8000-000000000001", name: "A" },
		]);
	});
});
