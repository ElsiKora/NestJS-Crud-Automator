import type { FindManyOptions, Repository } from "typeorm";

import { ApiFunctionKeyPageLoader } from "@class/api/function/key-page-loader.class";
import { And, Any, Between, Column, DataSource, Entity, Equal, In, JoinColumn, LessThan, ManyToOne, MoreThan, Not, Or, PrimaryColumn, Raw } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CEILING: number = 10_000;

/** Throws for an operand that already went through it, because a date text is no Date. */
const ISO = { from: (value: string): Date => new Date(value), to: (value: Date): string => value.toISOString() };
const CENTS = { from: (value: number): number => value / 100, to: (value: number): number => value * 100 };

@Entity("transformer_owners")
class TransformerOwnerEntity {
	@Column({ transformer: CENTS, type: "integer" })
	public credit!: number;

	@PrimaryColumn({ type: "integer" })
	public id!: number;
}

class TransformerPartEntity {
	@Column({ transformer: CENTS, type: "integer" })
	public weight!: number;
}

@Entity("transformer_items")
class TransformerItemEntity {
	@Column({ transformer: ISO, type: "varchar" })
	public at!: Date;

	@PrimaryColumn({ type: "integer" })
	public id!: number;

	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => TransformerOwnerEntity)
	public owner!: TransformerOwnerEntity;

	@Column(() => TransformerPartEntity)
	public part!: TransformerPartEntity;

	@Column({ transformer: [CENTS, { from: (value: number): number => value - 1, to: (value: number): number => value + 1 }], type: "integer" })
	public price!: number;
}

// A composite relation whose join column stores its value as the key column it references, so a bound on one passes on to the other.
@Entity("transformer_days")
class TransformerDayEntity {
	@PrimaryColumn({ transformer: CENTS, type: "integer" })
	public day!: number;

	@PrimaryColumn({ type: "integer" })
	public id!: number;

	@Column({ type: "varchar" })
	public name!: string;
}

@Entity("transformer_entries")
class TransformerEntryEntity {
	@Column({ transformer: CENTS, type: "integer" })
	public day!: number;

	@Column({ type: "integer" })
	public dayId!: number;

	@PrimaryColumn({ type: "integer" })
	public id!: number;

	@JoinColumn([
		{ name: "day", referencedColumnName: "day" },
		{ name: "dayId", referencedColumnName: "id" },
	])
	@ManyToOne(() => TransformerDayEntity)
	public parent!: TransformerDayEntity;
}

const day = (value: number): Date => new Date(Date.UTC(2026, 0, value));

describe("ApiFunctionKeyPageLoader conditions on columns with a transformer", () => {
	let dataSource: DataSource;
	let items: Repository<TransformerItemEntity>;

	beforeAll(async () => {
		dataSource = await new DataSource({ database: ":memory:", entities: [TransformerDayEntity, TransformerEntryEntity, TransformerItemEntity, TransformerOwnerEntity], synchronize: true, type: "better-sqlite3" }).initialize();
		items = dataSource.getRepository(TransformerItemEntity);
		await dataSource.getRepository(TransformerOwnerEntity).save([
			{ credit: 1, id: 1 },
			{ credit: 5, id: 2 },
		]);
		await items.save(Array.from({ length: 10 }, (_value: unknown, index: number): object => ({ at: day(index + 1), id: index + 1, owner: { id: index < 4 ? 1 : 2 }, part: { weight: index + 1 }, price: index + 1 })) as Array<TransformerItemEntity>);
	});

	afterAll(async () => {
		await dataSource.destroy();
	});

	it.each<[string, FindManyOptions<TransformerItemEntity>["where"], number]>([
		["a plain value", { price: 3 }, 1],
		["Equal", { price: Equal(3) }, 1],
		["MoreThan", { price: MoreThan(3) }, 7],
		["Between", { price: Between(3, 6) }, 4],
		["In", { price: In([3, 4, 5]) }, 3],
		["Not", { price: Not(3) }, 9],
		["Not over In", { price: Not(In([3, 4])) }, 8],
		["And", { price: And(MoreThan(3), LessThan(8)) }, 4],
		["Or", { price: Or(LessThan(3), MoreThan(8)) }, 4],
		["Raw", { price: Raw((alias: string): string => `${alias} > :low`, { low: 301 }) }, 7],
		["a joined entity", { owner: { credit: MoreThan(3) } }, 6],
		["an embedded part", { part: { weight: MoreThan(3) } }, 7],
		["every branch of an OR", [{ price: LessThan(3) }, { price: MoreThan(8) }], 4],
		[
			"two branches",
			[
				{ id: 1, price: MoreThan(3) },
				{ id: 9, price: MoreThan(3) },
			],
			1,
		],
		["a transformer that refuses its own output", { at: MoreThan(day(3)) }, 7],
	])("transforms the operand of %s once per statement", async (_label, where, matching) => {
		// A page of one row is full, so the count runs.
		const counted = await ApiFunctionKeyPageLoader.findAndCountUpTo(items, { take: 1, where }, CEILING);

		expect(counted).toMatchObject({ isTotalCountExact: true, totalCount: matching });
		expect(counted.items).toHaveLength(1);
		// The operators of the caller are still the ones it made, so a second read gives the same answer.
		expect((await ApiFunctionKeyPageLoader.findAndCountUpTo(items, { relations: { owner: true }, take: 1, where }, CEILING)).totalCount).toBe(matching);
	});

	it("leaves the operators of the caller as they are, nested and listed ones too", async () => {
		const nested = Not(In([3, 4]));
		const listed = And(MoreThan(3), LessThan(8));

		await ApiFunctionKeyPageLoader.findAndCountUpTo(items, { take: 1, where: [{ price: nested }, { price: listed }] }, CEILING);

		expect(nested.value).toEqual([3, 4]);
		expect((listed.value as unknown as Array<{ value: number }>).map(({ value }): number => value)).toEqual([3, 8]);
	});

	it("transforms a bound once for the join column it names and once for the key column it passes on to", async () => {
		const entries: Repository<TransformerEntryEntity> = dataSource.getRepository(TransformerEntryEntity);

		await dataSource.query("INSERT INTO transformer_days (day, id, name) VALUES (300, 1, 'x'), (400, 1, 'x'), (500, 1, 'x')");
		await dataSource.query('INSERT INTO transformer_entries (id, day, "dayId") VALUES (1, 300, 1), (2, 400, 1), (3, 500, 1)');

		const createOptions = (): FindManyOptions<TransformerEntryEntity> => ({ take: 1, where: { day: MoreThan(3), parent: { name: "x" } } });

		expect(await ApiFunctionKeyPageLoader.findMany(entries, { ...createOptions(), take: 5 })).toHaveLength(2);
		expect((await ApiFunctionKeyPageLoader.findAndCount(entries, createOptions()))[1]).toBe(2);
		expect((await ApiFunctionKeyPageLoader.findAndCountUpTo(entries, createOptions(), CEILING)).totalCount).toBe(2);
	});

	it("reads frozen options and operators, for a list with a count and for a joined row by its key", async () => {
		const freeze = Object.freeze as <T>(value: T) => T;
		const list = freeze({ relations: freeze({ owner: true }), skip: 0, take: 2, where: freeze({ price: freeze(MoreThan(3)) }) });

		expect(await ApiFunctionKeyPageLoader.findAndCountUpTo(items, list, CEILING)).toMatchObject({ isTotalCountExact: true, totalCount: 7 });
		expect(await ApiFunctionKeyPageLoader.findOne(items, freeze({ relations: freeze({ owner: true }), where: freeze({ id: Equal(5) }) }))).toMatchObject({ id: 5, owner: { id: 2 } });
		expect(await ApiFunctionKeyPageLoader.findOne(items, freeze({ relations: freeze({ owner: true }), where: freeze({ id: 5, price: freeze(Not(freeze(In([3, 4])))) }) }))).toMatchObject({ id: 5 });
	});

	it("keeps the class and the own fields of a copied operator", () => {
		const operator = Any([1, 2]);
		const copy = (ApiFunctionKeyPageLoader as unknown as { copyOperator: (condition: unknown) => typeof operator }).copyOperator(operator);

		expect(copy).not.toBe(operator);
		expect(copy).toEqual(operator);
		expect(Object.getPrototypeOf(copy)).toBe(Object.getPrototypeOf(operator));
	});
});
