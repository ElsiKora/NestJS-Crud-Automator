import "reflect-metadata";

import type { FindOperator } from "typeorm";
import type { INestApplicationContext } from "@nestjs/common";

import { Injectable } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Between, Column, Entity, Equal, In, JoinColumn, ManyToOne, MoreThan, Not, PrimaryColumn, Repository } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ApiService, ApiServiceBase } from "../../src/index";

// The entity holds whole units and the database a hundred times as much, so an operand transformed twice matches other rows.
const CENTS = { from: (stored: number): number => stored / 100, to: (units: unknown): unknown => (typeof units === "number" ? units * 100 : units) };

@Entity("own_operator_owners")
class OwnOperatorOwnerEntity {
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@Column({ transformer: CENTS, type: "int" })
	public limit!: number;
}

@Entity("own_operator_items")
class OwnOperatorItemEntity {
	@PrimaryColumn({ type: "int" })
	public id!: number;

	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => OwnOperatorOwnerEntity)
	public owner!: OwnOperatorOwnerEntity;

	@Column({ transformer: CENTS, type: "int" })
	public price!: number;
}

@Injectable()
@ApiService({ entity: OwnOperatorItemEntity })
class OwnOperatorItemService extends ApiServiceBase<OwnOperatorItemEntity> {
	@InjectRepository(OwnOperatorItemEntity)
	public readonly repository!: Repository<OwnOperatorItemEntity>;
}

const ITEMS: ReadonlyArray<[number, number]> = [
	[1, 1],
	[2, 2],
	[3, 3],
	[4, 300],
];

const OPERATORS: ReadonlyArray<[string, () => FindOperator<number>, Array<number>]> = [
	["Equal", (): FindOperator<number> => Equal(2), [2]],
	["MoreThan", (): FindOperator<number> => MoreThan(2), [3, 4]],
	["In", (): FindOperator<number> => In([1, 3]), [1, 3]],
	["Between", (): FindOperator<number> => Between(2, 3), [2, 3]],
	["Not of In", (): FindOperator<number> => Not(In([1, 3])), [2, 4]],
];

describe("A service call leaves the find operators of its caller alone (E2E)", () => {
	let app: INestApplicationContext;
	let service: OwnOperatorItemService;

	const idsOf = (items: Array<OwnOperatorItemEntity>): Array<number> => items.map(({ id }: OwnOperatorItemEntity): number => id).sort((left: number, right: number): number => left - right);

	beforeAll(async () => {
		const entities = [OwnOperatorItemEntity, OwnOperatorOwnerEntity];

		app = await (await Test.createTestingModule({ imports: [TypeOrmModule.forRoot({ database: ":memory:", entities, synchronize: true, type: "better-sqlite3" }), TypeOrmModule.forFeature(entities)], providers: [OwnOperatorItemService] }).compile()).init();
		service = app.get(OwnOperatorItemService);
	});

	beforeEach(async () => {
		await service.repository.clear();
		await service.repository.manager.save(OwnOperatorOwnerEntity, [
			{ id: 1, limit: 5 },
			{ id: 2, limit: 9 },
		]);
		await service.repository.save(ITEMS.map(([id, price]: [number, number]) => ({ id, owner: { id: id <= 2 ? 1 : 2 }, price })));
	});

	afterAll(async () => {
		await app?.close();
	});

	it.each(OPERATORS)("answers a repeated getMany and getList with one %s alike", async (_name: string, create: () => FindOperator<number>, ids: Array<number>) => {
		const where = { price: create() };

		for (let call: number = 0; call < 3; call++) {
			expect(idsOf(await service.getMany({ where }))).toEqual(ids);
			expect(idsOf((await service.getList({ where })).items)).toEqual(ids);
		}

		expect(where).toEqual({ price: create() });
	});

	it("answers a repeated getMany by a relation's column and by several branches alike", async () => {
		const where = [{ owner: { limit: In([9]) } }, { price: In([1]) }];

		for (let call: number = 0; call < 3; call++) {
			expect(idsOf(await service.getMany({ relations: { owner: true }, where }))).toEqual([1, 3, 4]);
		}
	});

	it("answers a repeated get alike", async () => {
		const where = { price: In([2]) };

		expect((await service.get({ where })).id).toBe(2);
		expect((await service.get({ where })).id).toBe(2);
	});

	it("updates and deletes the row a read before found with the same criteria", async () => {
		const criteria = { price: In([2]) };

		expect((await service.get({ where: criteria })).id).toBe(2);
		await service.update(criteria, { price: 7 });
		expect(criteria).toEqual({ price: In([2]) });
		expect(idsOf(await service.getMany({ where: { price: In([7]) } }))).toEqual([2]);

		const removed = { price: In([3]) };

		expect((await service.get({ where: removed })).id).toBe(3);
		await service.delete(removed);
		expect(removed).toEqual({ price: In([3]) });
		expect(idsOf(await service.getMany({}))).toEqual([1, 2, 4]);
	});
});
