import type { DataSourceOptions, FindManyOptions, ObjectLiteral, Relation, Repository } from "typeorm";

import { ApiFunctionKeyPageLoader } from "@class/api/function/key-page-loader.class";
import { Column, DataSource, DeleteDateColumn, Entity, Index, JoinColumn, ManyToMany, ManyToOne, OneToMany, OneToOne, PrimaryColumn, SelectQueryBuilder, Unique, ViewColumn, ViewEntity } from "typeorm";
import { afterEach, describe, expect, it, vi } from "vitest";

type TCapturedQuery = { isCacheDisabled: boolean; parameters: Array<unknown>; sql: string };

const CEILING: number = 10_000;

@Entity({ name: "count_regions" })
class CountRegionEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@Column({ type: "varchar" })
	public name!: string;
}

// Holds a key of every kind a join may prove, or fail to prove, it to-one by.
@Entity({ name: "count_owners" })
@Index(["partialCode"], { unique: true, where: "\"partialCode\" <> ''" })
// Only an entity schema types this option next to columns.
@Index(["manualCode"], { synchronize: false, unique: true } as never)
@Index(["indexedCode"], { unique: true })
@Index(["plainCode"])
@Unique(["deferredCode"], { deferrable: "INITIALLY DEFERRED" })
@Unique(["pairLeft", "pairRight"])
class CountOwnerEntity {
	@Column({ type: "varchar" })
	public deferredCode!: string;

	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@Column({ type: "varchar" })
	public indexedCode!: string;

	@Column({ type: "varchar" })
	public manualCode!: string;

	@Column({ type: "varchar" })
	public name!: string;

	@Column({ type: "varchar" })
	public pairLeft!: string;

	@Column({ type: "varchar" })
	public pairRight!: string;

	@Column({ type: "varchar" })
	public partialCode!: string;

	@Column({ type: "varchar" })
	public plainCode!: string;

	@JoinColumn({ name: "regionId" })
	@ManyToOne(() => CountRegionEntity)
	public region?: Relation<CountRegionEntity>;

	@Column({ type: "varchar", unique: true })
	public uniqueCode!: string;
}

@ViewEntity({ expression: "SELECT 1", name: "count_views" })
class CountViewEntity {
	@PrimaryColumn({ type: "varchar" })
	@ViewColumn()
	public id!: string;

	@ViewColumn()
	public name!: string;
}

@Entity({ name: "count_labels" })
class CountLabelEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@Column({ type: "varchar" })
	public name!: string;
}

const LOOSE = { createForeignKeyConstraints: false } as const;

@Entity({ name: "count_items", orderBy: { name: "ASC" } })
class CountItemEntity {
	@JoinColumn({ name: "deferredCode", referencedColumnName: "deferredCode" })
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byDeferred?: Relation<CountOwnerEntity>;

	@JoinColumn({ name: "indexedCode", referencedColumnName: "indexedCode" })
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byIndexed?: Relation<CountOwnerEntity>;

	@JoinColumn({ name: "manualCode", referencedColumnName: "manualCode" })
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byManual?: Relation<CountOwnerEntity>;

	@JoinColumn([
		{ name: "pairLeft", referencedColumnName: "pairLeft" },
		{ name: "pairRight", referencedColumnName: "pairRight" },
	])
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byPair?: Relation<CountOwnerEntity>;

	@JoinColumn({ name: "halfLeft", referencedColumnName: "pairLeft" })
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byPairHalf?: Relation<CountOwnerEntity>;

	@JoinColumn({ name: "partialCode", referencedColumnName: "partialCode" })
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byPartial?: Relation<CountOwnerEntity>;

	@JoinColumn({ name: "plainCode", referencedColumnName: "plainCode" })
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byPlain?: Relation<CountOwnerEntity>;

	@JoinColumn({ name: "uniqueCode", referencedColumnName: "uniqueCode" })
	@ManyToOne(() => CountOwnerEntity, LOOSE)
	public byUnique?: Relation<CountOwnerEntity>;

	@JoinColumn({ name: "viewId" })
	@ManyToOne(() => CountViewEntity, LOOSE)
	public byView?: Relation<CountViewEntity>;

	@DeleteDateColumn({ type: "timestamp" })
	public deletedAt?: Date | null;

	@OneToOne(() => CountDetailEntity, (detail: CountDetailEntity) => detail.item)
	public detail?: Relation<CountDetailEntity>;

	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ManyToMany(() => CountLabelEntity)
	public labels?: Array<Relation<CountLabelEntity>>;

	@OneToOne(() => CountDetailEntity, (detail: CountDetailEntity) => detail.looseItem)
	public looseDetail?: Relation<CountDetailEntity>;

	@Column({ type: "varchar" })
	public name!: string;

	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => CountOwnerEntity, { eager: true })
	public owner?: Relation<CountOwnerEntity>;

	@OneToMany(() => CountTagEntity, (tag: CountTagEntity) => tag.item)
	public tags?: Array<Relation<CountTagEntity>>;

	@PrimaryColumn({ type: "varchar" })
	public tenant!: string;
}

@Entity({ name: "count_details" })
class CountDetailEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@JoinColumn([
		{ name: "itemId", referencedColumnName: "id" },
		{ name: "itemTenant", referencedColumnName: "tenant" },
	])
	@OneToOne(() => CountItemEntity, (item: CountItemEntity) => item.detail)
	public item!: Relation<CountItemEntity>;

	// Declared one-to-one, but without the constraint TypeORM would create for it.
	@JoinColumn([
		{ name: "looseItemId", referencedColumnName: "id" },
		{ name: "looseItemTenant", referencedColumnName: "tenant" },
	])
	@OneToOne(() => CountItemEntity, (item: CountItemEntity) => item.looseDetail, LOOSE)
	public looseItem!: Relation<CountItemEntity>;

	@Column({ type: "varchar" })
	public name!: string;
}

@Entity({ name: "count_tags" })
class CountTagEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@JoinColumn([
		{ name: "itemId", referencedColumnName: "id" },
		{ name: "itemTenant", referencedColumnName: "tenant" },
	])
	@ManyToOne(() => CountItemEntity, (item: CountItemEntity) => item.tags)
	public item!: Relation<CountItemEntity>;

	@JoinColumn({ name: "labelId" })
	@ManyToOne(() => CountLabelEntity)
	public label?: Relation<CountLabelEntity>;

	@Column({ type: "varchar" })
	public name!: string;
}

const ENTITIES: Array<new () => object> = [CountRegionEntity, CountOwnerEntity, CountViewEntity, CountLabelEntity, CountItemEntity, CountDetailEntity, CountTagEntity];

const createItems = async (options: Record<string, unknown> = { type: "postgres" }): Promise<Repository<CountItemEntity>> => {
	const dataSource: DataSource = new DataSource({ entities: ENTITIES, ...options } as unknown as DataSourceOptions);

	// Metadata is enough to build SQL; the tests never connect.
	await (dataSource as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();
	vi.spyOn(dataSource, "createQueryRunner").mockReturnValue({ release: async (): Promise<void> => undefined } as never);

	return dataSource.getRepository(CountItemEntity);
};

/**
 * Runs a capped read over stubbed statements and returns its result with the count statements it built.
 * @param {Repository<CountItemEntity>} items - Repository of the read
 * @param {FindManyOptions<CountItemEntity>} options - Find options of the read
 * @param {{ databaseCount?: number | string; pageLength?: number }} [answers] - Count the database answers and rows of the page
 * @returns {Promise<{ counts: Array<TCapturedQuery>; page: Awaited<ReturnType<typeof ApiFunctionKeyPageLoader.findAndCountUpTo>> }>} The page and its count statements
 */
const read = async (items: Repository<CountItemEntity>, options: FindManyOptions<CountItemEntity>, answers: { databaseCount?: number | string; pageLength?: number } = {}): Promise<{ counts: Array<TCapturedQuery>; page: { isTotalCountExact: boolean; items: Array<CountItemEntity>; totalCount: number } }> => {
	const counts: Array<TCapturedQuery> = [];

	vi.spyOn(SelectQueryBuilder.prototype, "getMany").mockImplementation(async (): Promise<Array<never>> => Array.from({ length: answers.pageLength ?? options.take ?? 0 }, (): never => new CountItemEntity() as never));
	vi.spyOn(SelectQueryBuilder.prototype, "getRawOne").mockImplementation(async function (this: SelectQueryBuilder<ObjectLiteral>): Promise<never> {
		const [sql, parameters]: [string, Array<unknown>] = this.getQueryAndParameters();

		counts.push({ isCacheDisabled: this.expressionMap.cache === false, parameters, sql });

		return { cnt: answers.databaseCount ?? 7 } as never;
	});

	return { counts, page: await ApiFunctionKeyPageLoader.findAndCountUpTo(items, options, CEILING) };
};

const readCount = async (items: Repository<CountItemEntity>, options: FindManyOptions<CountItemEntity>): Promise<TCapturedQuery> => {
	const { counts }: { counts: Array<TCapturedQuery> } = await read(items, { take: 2, ...options });

	expect(counts).toHaveLength(1);

	return counts[0] as TCapturedQuery;
};

describe("ApiFunctionKeyPageLoader.findAndCountUpTo", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe("the total", () => {
		it.each([
			[CEILING, true, CEILING],
			[String(CEILING), true, CEILING],
			[CEILING + 1, false, CEILING],
		] as const)("reads a database count of %s as exact %s", async (databaseCount, isTotalCountExact, totalCount) => {
			const { page } = await read(await createItems(), { take: 2 }, { databaseCount });

			expect(page).toMatchObject({ isTotalCountExact, totalCount });
		});

		it.each([
			["a page shorter than its limit", { skip: 4, take: 3 }, 1, { isTotalCountExact: true, totalCount: 5 }],
			["an empty first page", { take: 3 }, 0, { isTotalCountExact: true, totalCount: 0 }],
			["a read without a limit", {}, 6, { isTotalCountExact: true, totalCount: 6 }],
			["a short page that ends at the ceiling", { skip: CEILING - 1, take: 3 }, 1, { isTotalCountExact: true, totalCount: CEILING }],
			["a short page beyond the ceiling", { skip: CEILING, take: 3 }, 1, { isTotalCountExact: false, totalCount: CEILING }],
		] as const)("comes from %s without a count statement", async (_label, options, pageLength, expected) => {
			const { counts, page } = await read(await createItems(), options, { pageLength });

			expect(page).toMatchObject(expected);
			expect(counts).toEqual([]);
		});

		it.each([
			["a full page", { take: 3 }, 3],
			["an empty page after the first", { skip: 3, take: 3 }, 0],
		] as const)("is counted for %s", async (_label, options, pageLength) => {
			const { counts } = await read(await createItems(), options, { pageLength });

			expect(counts).toHaveLength(1);
		});
	});

	it("keeps a findAndCount the repository defines itself and applies the ceiling to its total", async () => {
		const base: Repository<CountItemEntity> = await createItems();
		const findAndCount = vi.fn(async (): Promise<[Array<CountItemEntity>, number]> => [[new CountItemEntity()], 12_345]);
		const items: Repository<CountItemEntity> = base.extend({ findAndCount });
		const options: FindManyOptions<CountItemEntity> = { take: 1, where: { name: "first" } };

		expect(await ApiFunctionKeyPageLoader.findAndCountUpTo(items, options, CEILING)).toMatchObject({ isTotalCountExact: false, totalCount: CEILING });
		expect(findAndCount).toHaveBeenCalledWith(options);

		findAndCount.mockResolvedValue([[new CountItemEntity()], CEILING]);

		expect(await ApiFunctionKeyPageLoader.findAndCountUpTo(items, options, CEILING)).toMatchObject({ isTotalCountExact: true, totalCount: CEILING });
	});

	describe("the count statement", () => {
		it("counts plain rows of a limited subquery, without the eager join, the default order of the entity and the query cache", async () => {
			const { isCacheDisabled, parameters, sql }: TCapturedQuery = await readCount(await createItems(), { order: { name: "DESC" }, where: { name: "first" } });

			expect(sql).toBe('SELECT COUNT(1) AS "cnt" FROM (SELECT 1 AS "counted" FROM "count_items" "CountItemEntity" WHERE ( (("CountItemEntity"."name" = $1)) ) AND ( "CountItemEntity"."deletedAt" IS NULL ) LIMIT 10001) "crud_automator_count"');
			expect(parameters).toEqual(["first"]);
			expect(isCacheDisabled).toBe(true);
			expect((await readCount(await createItems(), {})).sql).not.toContain("ORDER BY");
		});

		it("counts rows, not distinct selected values, when the read names its selection", async () => {
			const { sql }: TCapturedQuery = await readCount(await createItems(), { select: { name: true } });

			expect(sql).toContain('SELECT 1 AS "counted"');
			expect(sql).not.toContain("DISTINCT");
		});

		it.each([
			["the primary key", { owner: { name: "first" } }],
			["a unique column", { byUnique: { name: "first" } }],
			["a unique index", { byIndexed: { name: "first" } }],
			["a unique constraint of two columns", { byPair: { name: "first" } }],
			["the primary key at every step of a chain", { owner: { region: { name: "first" } } }],
			["the constraint of an inverse one-to-one", { detail: { name: "first" } }],
		] as const)("reads plain rows through a to-one join over %s", async (_label, where) => {
			const { sql }: TCapturedQuery = await readCount(await createItems(), { where });

			expect(sql).toContain("JOIN");
			expect(sql).toContain('SELECT 1 AS "counted"');
			expect(sql).not.toContain("DISTINCT");
		});

		it.each([
			["a partial unique index", { byPartial: { name: "first" } }],
			["a unique index TypeORM does not create", { byManual: { name: "first" } }],
			["an index that is not unique", { byPlain: { name: "first" } }],
			["a deferrable unique constraint", { byDeferred: { name: "first" } }],
			["half of a unique constraint", { byPairHalf: { name: "first" } }],
			["the key of a view", { byView: { name: "first" } }],
			["an inverse one-to-one without a constraint", { looseDetail: { name: "first" } }],
			["a one-to-many relation", { tags: { name: "first" } }],
			["a to-one relation behind a one-to-many", { tags: { label: { name: "first" } } }],
		] as const)("reads distinct primary keys through a join over %s", async (_label, where) => {
			const { sql }: TCapturedQuery = await readCount(await createItems(), { where: where as FindManyOptions<CountItemEntity>["where"] });

			expect(sql).toContain('SELECT DISTINCT "CountItemEntity"."id" AS "counted_key_0", "CountItemEntity"."tenant" AS "counted_key_1" FROM');
			expect(sql).toContain(`LIMIT ${String(CEILING + 1)}) "crud_automator_count"`);
		});

		it("proves a to-one join on CockroachDB by the primary key only, where TypeORM drops the condition of a partial unique index", async () => {
			const items: Repository<CountItemEntity> = await createItems({ timeTravelQueries: false, type: "cockroachdb" });

			expect((await readCount(items, { where: { owner: { name: "first" } } })).sql).not.toContain("DISTINCT");
			expect((await readCount(items, { where: { byPartial: { name: "first" } } })).sql).toContain("DISTINCT");
			expect((await readCount(items, { where: { byUnique: { name: "first" } } })).sql).toContain("DISTINCT");
		});

		it("takes no row lock", async () => {
			const { sql }: TCapturedQuery = await readCount(await createItems(), { lock: { mode: "pessimistic_write", tables: ["count_items"] } });

			expect(sql).not.toContain("FOR UPDATE");
		});

		it("keeps the row limit in the syntax of the driver, sorts distinct keys only on SQL Server and keeps its dirty read", async () => {
			// The driver option keeps TypeORM from loading the package; the tests never connect.
			const mssql: Repository<CountItemEntity> = await createItems({ driver: {}, type: "mssql" });
			const oracle: DataSourceOptions["type"] = "oracle";
			const items: Repository<CountItemEntity> = await createItems();

			(items.manager.dataSource.driver.options as { type: string }).type = oracle;

			expect((await readCount(mssql, { lock: { mode: "dirty_read" } })).sql).toMatch(/ WITH \(NOLOCK\) .* ORDER BY \(SELECT NULL\) OFFSET 0 ROWS FETCH NEXT 10001 ROWS ONLY\) "crud_automator_count"$/u);
			expect((await readCount(mssql, { where: { tags: { name: "first" } } })).sql).toMatch(/SELECT DISTINCT .* ORDER BY "counted_key_0" ASC OFFSET 0 ROWS FETCH NEXT 10001 ROWS ONLY\) "crud_automator_count"$/u);
			expect((await readCount(items, { where: { tags: { name: "first" } } })).sql).toMatch(/SELECT DISTINCT (?:(?!ORDER BY).)* FETCH NEXT 10001 ROWS ONLY\) "crud_automator_count"$/u);
		});
	});
});
