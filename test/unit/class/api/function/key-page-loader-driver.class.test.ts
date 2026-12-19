import type { DataSourceOptions, ObjectLiteral } from "typeorm";

import { ApiFunctionKeyPageLoader } from "@class/api/function/key-page-loader.class";
import { KeyPageSoleEagerEntryEntity, KeyPageSoleEntryEntity, KeyPageSoleOwnerEntity } from "@test/unit/class/api/function/fixture/key-page-sole.entity";
import { KeyPageRowLockDocumentEntity, KeyPageRowLockOperatorEntity } from "@test/unit/class/api/function/fixture/key-page-row-lock.entity";
import { KeyPageMysqlStampEntity, KeyPageSqliteStampEntity } from "@test/unit/class/api/function/fixture/key-page-stamp.entity";
import { And, DataSource, LessThan, MoreThanOrEqual, SelectQueryBuilder } from "typeorm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("ApiFunctionKeyPageLoader on other drivers", () => {
	const FROM: Date = new Date("2024-03-01T10:00:01.000Z");
	const TO: Date = new Date("2024-03-01T10:00:03.000Z");
	let sqlite: DataSource;

	beforeAll(async () => {
		sqlite = new DataSource({ database: ":memory:", entities: [KeyPageSqliteStampEntity], synchronize: true, type: "better-sqlite3" });
		await sqlite.initialize();

		for (const second of [0, 1, 2, 3, 4]) {
			await sqlite.query('INSERT INTO "key_page_sqlite_stamps" ("id", "stampedAt") VALUES (?, ?)', [`stamp-${String(second)}`, `2024-03-01T10:00:0${String(second)}.000Z`]);
		}
	});

	afterAll(async () => {
		await sqlite.destroy();
	});

	it("reads a composed condition on a transformed SQLite datetime column through the transformer once per operand", async () => {
		const stamps: Array<KeyPageSqliteStampEntity> = await ApiFunctionKeyPageLoader.findMany(sqlite.getRepository(KeyPageSqliteStampEntity), { order: { id: "ASC" }, where: { stampedAt: And(MoreThanOrEqual(FROM), LessThan(TO)) } });

		expect(stamps.map(({ id }: KeyPageSqliteStampEntity): string => id)).toEqual(["stamp-1", "stamp-2"]);
	});

	it("binds a composed condition on a transformed MySQL timestamp column as the transformer returns it", async () => {
		// A stub driver keeps TypeORM from loading a mysql package, which the project does not install; the test never connects.
		const mysql: DataSource = new DataSource({ connectorPackage: "mysql2", database: "stamps", driver: { isStub: true }, entities: [KeyPageMysqlStampEntity], type: "mysql" } as unknown as DataSourceOptions);

		await (mysql as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();

		const repository = mysql.getRepository(KeyPageMysqlStampEntity);
		const find = vi.spyOn(repository, "find").mockResolvedValue([]);

		await ApiFunctionKeyPageLoader.findMany(repository, { where: { stampedAt: And(MoreThanOrEqual(FROM), LessThan(TO)) } });

		const [, parameters]: [string, Array<unknown>] = repository
			.createQueryBuilder()
			.setFindOptions(find.mock.calls[0]?.[0] ?? {})
			.getQueryAndParameters();

		expect(parameters).toEqual(["2024-03-01 10:00:01.000", "2024-03-01 10:00:03.000"]);
	});
});

describe("ApiFunctionKeyPageLoader.findOne with a row lock", () => {
	const OPERATOR_ID: string = "operator-1";
	const OTHER_OPERATOR_ID: string = "operator-2";
	const DOCUMENT_ID: string = "document-1";
	const WRITE_LOCK = { mode: "pessimistic_write" } as const;

	/**
	 * Builds the metadata of a data source that never connects.
	 * @param {"mysql" | "oracle"} type - Driver type of the data source
	 * @returns {Promise<DataSource>} Data source with built metadata
	 */
	async function createStub(type: "mysql" | "oracle"): Promise<DataSource> {
		// A stub driver keeps TypeORM from opening a connection; the test never connects.
		const dataSource: DataSource = new DataSource({ connectorPackage: "mysql2", database: "operators", driver: { isStub: true }, entities: [KeyPageRowLockOperatorEntity, KeyPageRowLockDocumentEntity], type } as unknown as DataSourceOptions);

		await (dataSource as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();

		return dataSource;
	}

	/**
	 * Answers each `getOne` of a query builder in turn and records its SQL.
	 * @param {Array<unknown>} answers - Entity or null each call answers, in order
	 * @returns {Array<string>} SQL of each call, filled as the calls run
	 */
	function answerGetOne(answers: Array<unknown>): Array<string> {
		const queries: Array<string> = [];

		vi.spyOn(SelectQueryBuilder.prototype, "getOne").mockImplementation(async function (this: SelectQueryBuilder<ObjectLiteral>): Promise<unknown> {
			queries.push(this.getQuery());

			return await Promise.resolve(answers.shift() ?? null);
		});

		return queries;
	}

	const operator = (id: string): KeyPageRowLockOperatorEntity => Object.assign(new KeyPageRowLockOperatorEntity(), { id, name: "First", rank: 1 });

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("locks at most one row of an Oracle read without joins by ROWNUM in the statement that locks", async () => {
		const repository = (await createStub("oracle")).getRepository(KeyPageRowLockOperatorEntity);
		const queries: Array<string> = answerGetOne([operator(OPERATOR_ID)]);
		const find = vi.spyOn(repository, "find");
		const findOne = vi.spyOn(repository, "findOne");

		expect(await ApiFunctionKeyPageLoader.findOne(repository, { lock: WRITE_LOCK, where: { rank: 1 } })).toEqual(operator(OPERATOR_ID));
		expect(find).not.toHaveBeenCalled();
		expect(findOne).not.toHaveBeenCalled();
		expect(queries).toHaveLength(1);
		expect(queries[0]).toMatch(/ AND ROWNUM <= 1 FOR UPDATE$/u);
		expect(queries[0]).not.toMatch(/FETCH|OFFSET/u);
	});

	it("applies ROWNUM to every branch of an Oracle array WHERE", async () => {
		const repository = (await createStub("oracle")).getRepository(KeyPageRowLockOperatorEntity);
		const queries: Array<string> = answerGetOne([null]);

		expect(await ApiFunctionKeyPageLoader.findOne(repository, { lock: WRITE_LOCK, where: [{ rank: 1 }, { id: OTHER_OPERATOR_ID }] })).toBeNull();
		expect(queries[0]).toMatch(/WHERE \(\(\(.+\)\) OR \(\(.+\)\)\) AND ROWNUM <= 1 FOR UPDATE$/u);
	});

	it.each([
		["a joined", { relations: { operator: true }, where: { operator: { rank: 1 } } }],
		["an ordered", { order: { id: "DESC" }, where: { id: DOCUMENT_ID } }],
	] as const)("reads the first key of %s Oracle read without a lock, then locks and loads that key under the whole read", async (_kind: string, read: object) => {
		const repository = (await createStub("oracle")).getRepository(KeyPageRowLockDocumentEntity);
		const document: KeyPageRowLockDocumentEntity = Object.assign(new KeyPageRowLockDocumentEntity(), { id: DOCUMENT_ID });
		const findOne = vi.spyOn(repository, "findOne").mockResolvedValue(Object.assign(new KeyPageRowLockDocumentEntity(), { id: DOCUMENT_ID }));
		const queries: Array<string> = answerGetOne([document]);

		expect(await ApiFunctionKeyPageLoader.findOne(repository, { ...read, lock: WRITE_LOCK })).toBe(document);

		const keyRead = findOne.mock.calls[0]?.[0];

		expect(findOne).toHaveBeenCalledOnce();
		expect(keyRead?.lock).toBeUndefined();
		expect(keyRead?.relations).toBeUndefined();
		expect(keyRead?.loadEagerRelations).toBe(false);
		expect(keyRead?.select).toEqual({ id: true });
		expect(keyRead?.where).toEqual((read as { where: unknown }).where);
		expect(queries).toHaveLength(1);
		expect(queries[0]).toMatch(/ FOR UPDATE$/u);
		expect(queries[0]).not.toMatch(/FETCH|OFFSET|ROWNUM/u);
		expect(queries[0]).toMatch(/WHERE \(.+\) AND .*"id" = :/u);
	});

	it("reads the next first key when a concurrent write moved the row out of the read", async () => {
		const repository = (await createStub("oracle")).getRepository(KeyPageRowLockDocumentEntity);
		const second: KeyPageRowLockDocumentEntity = Object.assign(new KeyPageRowLockDocumentEntity(), { id: "document-2" });
		const findOne = vi
			.spyOn(repository, "findOne")
			.mockResolvedValueOnce(Object.assign(new KeyPageRowLockDocumentEntity(), { id: DOCUMENT_ID }))
			.mockResolvedValueOnce(Object.assign(new KeyPageRowLockDocumentEntity(), { id: "document-2" }));

		answerGetOne([null, second]);

		expect(await ApiFunctionKeyPageLoader.findOne(repository, { lock: WRITE_LOCK, relations: { operator: true }, where: { operator: { rank: 1 } } })).toBe(second);
		expect(findOne).toHaveBeenCalledTimes(2);
	});

	it("answers null after three keys missed, each a different one, as a concurrent delete answers", async () => {
		const repository = (await createStub("oracle")).getRepository(KeyPageRowLockDocumentEntity);
		const findOne = vi.spyOn(repository, "findOne");

		for (const id of ["document-1", "document-2", "document-3", "document-4"]) {
			findOne.mockResolvedValueOnce(Object.assign(new KeyPageRowLockDocumentEntity(), { id }));
		}

		// Every locking read misses, as under a write that keeps moving the first row out of the read
		const queries: Array<string> = answerGetOne([null, null, null, null]);

		expect(await ApiFunctionKeyPageLoader.findOne(repository, { lock: WRITE_LOCK, relations: { operator: true }, where: { operator: { rank: 1 } } })).toBeNull();
		expect(findOne).toHaveBeenCalledTimes(3);
		expect(queries).toHaveLength(3);
		expect(queries.every((query: string): boolean => / FOR UPDATE$/u.test(query))).toBe(true);
	});

	it("answers null for a joined Oracle read whose key read finds no row", async () => {
		const repository = (await createStub("oracle")).getRepository(KeyPageRowLockDocumentEntity);
		const queries: Array<string> = answerGetOne([]);

		vi.spyOn(repository, "findOne").mockResolvedValue(null);

		expect(await ApiFunctionKeyPageLoader.findOne(repository, { lock: WRITE_LOCK, relations: { operator: true }, where: { id: DOCUMENT_ID } })).toBeNull();
		expect(queries).toHaveLength(0);
	});

	it.each([
		["an unlocked Oracle read", "oracle", undefined],
		["an optimistic Oracle read", "oracle", { mode: "optimistic", version: 1 }],
		["a dirty_read Oracle read", "oracle", { mode: "dirty_read" }],
		["a pessimistic read on another driver", "mysql", WRITE_LOCK],
	] as const)("keeps the TypeORM findOne of %s", async (_kind: string, type: "mysql" | "oracle", lock: unknown) => {
		const repository = (await createStub(type)).getRepository(KeyPageRowLockOperatorEntity);
		const find = vi.spyOn(repository, "find").mockResolvedValue([]);
		const findOne = vi.spyOn(repository, "findOne").mockResolvedValue(null);
		const queries: Array<string> = answerGetOne([]);

		await ApiFunctionKeyPageLoader.findOne(repository, { lock: lock as never, where: { id: OPERATOR_ID } });

		expect(findOne).toHaveBeenCalledOnce();
		expect(findOne.mock.calls[0]?.[0].lock).toEqual(lock);
		expect(find).not.toHaveBeenCalled();
		expect(queries).toHaveLength(0);
	});
});

describe("ApiFunctionKeyPageLoader.findSole on SQLite", () => {
	const MILLISECOND: Date = new Date("2026-01-15T10:00:00.123Z");
	const NEXT_MILLISECOND: Date = new Date("2026-01-15T10:00:00.124Z");
	let sqlite: DataSource;

	const insert = async (id: string, createdAt: string): Promise<void> => {
		await sqlite.query('INSERT INTO "key_page_sole_entries" ("createdAt", "id", "ownerId") VALUES (?, ?, ?)', [createdAt, id, "owner-a"]);
	};

	beforeAll(async () => {
		sqlite = new DataSource({ database: ":memory:", entities: [KeyPageSoleEntryEntity, KeyPageSoleOwnerEntity], synchronize: true, type: "better-sqlite3" });
		await sqlite.initialize();
		await sqlite.query('INSERT INTO "key_page_sole_owners" ("id", "name") VALUES (?, ?)', ["owner-a", "Owner A"]);
	});

	beforeEach(async () => {
		await sqlite.query('DELETE FROM "key_page_sole_entries"');
	});

	afterAll(async () => {
		await sqlite.destroy();
	});

	it.each([
		["without joins", {}],
		["with a joined relation", { relations: { owner: true } }],
	] as const)("finds the one row of a millisecond %s", async (_label, read) => {
		await insert("entry-a", "2026-01-15 10:00:00.123456");

		const sole = await ApiFunctionKeyPageLoader.findSole(sqlite.getRepository(KeyPageSoleEntryEntity), { ...read, where: { createdAt: And(MoreThanOrEqual(MILLISECOND), LessThan(NEXT_MILLISECOND)), id: "entry-a" } });

		expect(sole.isAmbiguous).toBe(false);
		expect(sole.item?.id).toBe("entry-a");
	});

	it.each([
		["without joins", {}],
		["with a joined relation", { relations: { owner: true } }],
	] as const)("tells several rows of one key in a millisecond apart %s, which hydration merges into one entity", async (_label, read) => {
		await insert("entry-a", "2026-01-15 10:00:00.123456");
		await insert("entry-a", "2026-01-15 10:00:00.123789");

		const sole = await ApiFunctionKeyPageLoader.findSole(sqlite.getRepository(KeyPageSoleEntryEntity), { ...read, where: { createdAt: And(MoreThanOrEqual(MILLISECOND), LessThan(NEXT_MILLISECOND)), id: "entry-a" } });

		expect(sole).toEqual({ isAmbiguous: true, item: null });
	});

	it("finds no row of an empty millisecond", async () => {
		await insert("entry-a", "2026-01-15 10:00:00.124001");

		const sole = await ApiFunctionKeyPageLoader.findSole(sqlite.getRepository(KeyPageSoleEntryEntity), { where: { createdAt: And(MoreThanOrEqual(MILLISECOND), LessThan(NEXT_MILLISECOND)), id: "entry-a" } });

		expect(sole).toEqual({ isAmbiguous: false, item: null });
	});
});

describe("ApiFunctionKeyPageLoader.assertSoleRead", () => {
	const SOURCE: string = 'Controller "LedgerController" route "get"';
	const WHERE: object = { createdAt: And(MoreThanOrEqual(new Date("2026-01-15T10:00:00.123Z")), LessThan(new Date("2026-01-15T10:00:00.124Z"))), id: "entry-a" };
	let mysql: DataSource;
	let sqlite: DataSource;

	beforeAll(async () => {
		// A stub driver keeps TypeORM from loading a mysql package, which the project does not install; the test never connects.
		mysql = new DataSource({ connectorPackage: "mysql2", database: "ledger", driver: { isStub: true }, entities: [KeyPageSoleEagerEntryEntity, KeyPageSoleEntryEntity, KeyPageSoleOwnerEntity], type: "mysql" } as unknown as DataSourceOptions);
		await (mysql as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();
		sqlite = new DataSource({ database: ":memory:", entities: [KeyPageSoleEagerEntryEntity, KeyPageSoleEntryEntity, KeyPageSoleOwnerEntity], synchronize: true, type: "better-sqlite3" });
		await sqlite.initialize();
	});

	afterAll(async () => {
		await sqlite.destroy();
	});

	it.each([
		["an eager relation", KeyPageSoleEagerEntryEntity, {}],
		["a requested relation", KeyPageSoleEntryEntity, { relations: { owner: true } }],
		["a requested relation path", KeyPageSoleEntryEntity, { relations: ["owner"] }],
		["a condition on a relation", KeyPageSoleEntryEntity, { where: { ...WHERE, owner: { name: "owner-a" } } }],
	])("refuses %s on MySQL, which reads the row back by the key a Date holds", (_label: string, entity: new () => object, read: object) => {
		expect(() => {
			ApiFunctionKeyPageLoader.assertSoleRead(mysql.getRepository(entity), { where: WHERE, ...read }, SOURCE);
		}).toThrow(`${SOURCE} reads a row by the millisecond its path names and loads relation "owner" of entity "${entity.name}": the mysql driver reads a row with its relations back by the key a JavaScript Date holds, which drops what the column keeps below the millisecond, so a stored row could answer 404 and several rows of the millisecond could answer as none. Declare the key column with precision 0 to 3, so the path matches it exactly, or load no relation in the GET`);
	});

	it.each([
		["no relation", KeyPageSoleEntryEntity, {}],
		["an eager relation the read skips", KeyPageSoleEagerEntryEntity, { loadEagerRelations: false }],
		["a relation the read sets to false", KeyPageSoleEntryEntity, { relations: { owner: false } }],
	])("keeps a read with %s on MySQL", (_label: string, entity: new () => object, read: object) => {
		expect(() => {
			ApiFunctionKeyPageLoader.assertSoleRead(mysql.getRepository(entity), { where: WHERE, ...read }, SOURCE);
		}).not.toThrow();
	});

	it("keeps an eager relation on SQLite, which binds the key text it read", () => {
		expect(() => {
			ApiFunctionKeyPageLoader.assertSoleRead(sqlite.getRepository(KeyPageSoleEagerEntryEntity), { relations: { owner: true }, where: WHERE }, SOURCE);
		}).not.toThrow();
	});

	it("refuses a sole read on MySQL whose scope condition joins a relation, before it reads", async () => {
		// The stub driver cannot run a query, so the refusal is the only answer the read can give.
		await expect(ApiFunctionKeyPageLoader.findSole(mysql.getRepository(KeyPageSoleEntryEntity), { where: { ...WHERE, owner: { name: "owner-a" } } })).rejects.toThrow('GET of entity "KeyPageSoleEntryEntity" reads a row by the millisecond its path names and loads relation "owner"');
	});
});
