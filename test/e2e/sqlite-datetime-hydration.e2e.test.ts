import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";

import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { getDataSourceToken, getRepositoryToken, TypeOrmModule } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiAuthorizationModule, ApiSubscriberModule } from "../../src/index";
import { E2eSqliteDatetimeEntryController, E2eSqliteDatetimeEntryEntity, E2eSqliteDatetimeEntryService } from "./sqlite-datetime-hydration";

type TEntryItem = { createdAt: string; id: string; postedAt: string };
type TStoredRow = { createdAt: string; id: string; postedAt: string };

const ORIGINAL_TIMEZONE: string | undefined = process.env.TZ;
// A zone east of UTC, so local-time hydration of UTC text shifts every instant by three hours.
const PROCESS_TIMEZONE: string = "Europe/Moscow";

// UTC wall-clock text with 0 to 9 fractional digits, as TypeORM (3 digits) or another writer stores it.
const STORED_ROWS: ReadonlyArray<TStoredRow> = [
	{ createdAt: "2026-01-01 12:00:07", id: "E0", postedAt: "2026-03-29 23:30:00" },
	{ createdAt: "2026-01-01 12:00:07.2", id: "E1", postedAt: "2026-03-29 23:30:00.1" },
	{ createdAt: "2026-01-01 12:00:07.20", id: "E2", postedAt: "2026-03-29 23:30:00.12" },
	{ createdAt: "2026-01-01 12:00:07.200", id: "E3", postedAt: "2026-03-29 23:30:00.123" },
	{ createdAt: "2026-01-01 12:00:07.2001", id: "E4", postedAt: "2026-03-29 23:30:00.1234" },
	{ createdAt: "2026-01-01 12:00:07.200100", id: "E6", postedAt: "2026-03-29 23:30:00.123456" },
	{ createdAt: "2026-01-01T12:00:07.200999999", id: "E9", postedAt: "2026-03-29T23:30:00.999999999" },
];
const EXPECTED_ITEMS: ReadonlyArray<TEntryItem> = [
	{ createdAt: "2026-01-01T12:00:07.000Z", id: "E0", postedAt: "2026-03-29T23:30:00.000Z" },
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "E1", postedAt: "2026-03-29T23:30:00.100Z" },
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "E2", postedAt: "2026-03-29T23:30:00.120Z" },
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "E3", postedAt: "2026-03-29T23:30:00.123Z" },
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "E4", postedAt: "2026-03-29T23:30:00.123Z" },
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "E6", postedAt: "2026-03-29T23:30:00.123Z" },
	{ createdAt: "2026-01-01T12:00:07.200Z", id: "E9", postedAt: "2026-03-29T23:30:00.999Z" },
];

describe("SQLite datetime text with any count of fractional digits hydrates as the UTC TypeORM writes (E2E)", () => {
	let app: INestApplication | undefined;
	let dataSource: DataSource;
	let fastify: { inject: (options: { method: string; url: string }) => Promise<{ json: () => unknown; statusCode: number }> };

	beforeAll(async () => {
		process.env.TZ = PROCESS_TIMEZONE;
		const moduleReference = await Test.createTestingModule({
			controllers: [E2eSqliteDatetimeEntryController],
			imports: [TypeOrmModule.forRoot({ database: ":memory:", entities: [E2eSqliteDatetimeEntryEntity], synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature([E2eSqliteDatetimeEntryEntity]), ApiAuthorizationModule.forRoot(), ApiSubscriberModule],
			providers: [E2eSqliteDatetimeEntryService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter());
		await app.init();
		dataSource = app.get<DataSource>(getDataSourceToken());
		fastify = app.getHttpAdapter().getInstance();

		for (const { createdAt, id, postedAt } of STORED_ROWS) {
			await dataSource.query(`INSERT INTO e2e_sqlite_datetime_entries (id, "createdAt", "postedAt") VALUES (?, ?, ?)`, [id, createdAt, postedAt]);
		}
	});

	afterAll(async () => {
		await app?.close();

		if (ORIGINAL_TIMEZONE === undefined) {
			delete process.env.TZ;
		} else {
			process.env.TZ = ORIGINAL_TIMEZONE;
		}
	});

	it("runs in a zone east of UTC", () => {
		expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-180);
	});

	it("answers a GET_LIST with every key and non-key datetime as its UTC instant", async () => {
		const response = await fastify.inject({ method: "GET", url: "/sqlite-datetime-entries?limit=10&page=1" });

		expect(response.statusCode, JSON.stringify(response.json())).toBe(HttpStatus.OK);
		expect((response.json() as { items: Array<TEntryItem> }).items).toEqual(EXPECTED_ITEMS);
	});

	it("writes a Date as UTC text with three fractional digits and reads it back as the same instant", async () => {
		const repository: Repository<E2eSqliteDatetimeEntryEntity> = app?.get<Repository<E2eSqliteDatetimeEntryEntity>>(getRepositoryToken(E2eSqliteDatetimeEntryEntity)) as Repository<E2eSqliteDatetimeEntryEntity>;
		const instant: Date = new Date("2026-06-01T08:15:30.456Z");

		await repository.insert({ createdAt: instant, id: "W1", postedAt: instant });

		const [stored] = (await dataSource.query(`SELECT "createdAt", "postedAt" FROM e2e_sqlite_datetime_entries WHERE id = 'W1'`)) as Array<{ createdAt: string; postedAt: string }>;
		const response = await fastify.inject({ method: "GET", url: "/sqlite-datetime-entries?limit=10&page=1" });

		expect(stored).toEqual({ createdAt: "2026-06-01 08:15:30.456", postedAt: "2026-06-01 08:15:30.456" });
		expect((response.json() as { items: Array<TEntryItem> }).items.find((item: TEntryItem): boolean => item.id === "W1")).toEqual({ createdAt: "2026-06-01T08:15:30.456Z", id: "W1", postedAt: "2026-06-01T08:15:30.456Z" });
		await dataSource.query(`DELETE FROM e2e_sqlite_datetime_entries WHERE id = 'W1'`);
	});
});
