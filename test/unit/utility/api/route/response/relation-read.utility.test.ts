import "reflect-metadata";

import { EApiControllerRelationReferenceShape } from "@enum/decorator/api";
import { ApiRouteResponseRelationRead } from "@utility/api/route/response/relation-read.utility";
import { ChildEntity, Column, DataSource, DeleteDateColumn, Entity, JoinColumn, ManyToOne, OneToMany, OneToOne, PrimaryColumn, PrimaryGeneratedColumn, type Relation, TableInheritance } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

@Entity("relation_read_unit_targets")
class RelationReadUnitTargetEntity {
	@Column({ type: "varchar", unique: true })
	public code!: string;

	@PrimaryGeneratedColumn("uuid")
	public id!: string;
}

@Entity("relation_read_unit_soft_targets")
class RelationReadUnitSoftTargetEntity {
	@DeleteDateColumn()
	public deletedAt?: Date | null;

	@PrimaryGeneratedColumn("uuid")
	public id!: string;
}

@Entity("relation_read_unit_assets")
@TableInheritance({ column: { name: "kind", type: "varchar" } })
class RelationReadUnitAssetEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;
}

@ChildEntity("image")
class RelationReadUnitImageEntity extends RelationReadUnitAssetEntity {}

@Entity("relation_read_unit_pairs")
class RelationReadUnitPairEntity {
	@PrimaryColumn({ type: "varchar" })
	public code!: string;

	@PrimaryColumn({ type: "varchar" })
	public region!: string;
}

@Entity("relation_read_unit_rows")
class RelationReadUnitRowEntity {
	@ManyToOne(() => RelationReadUnitAssetEntity)
	public asset!: Relation<RelationReadUnitAssetEntity>;

	@OneToMany(() => RelationReadUnitChildEntity, (child: RelationReadUnitChildEntity) => child.row)
	public children!: Array<RelationReadUnitChildEntity>;

	@ManyToOne(() => RelationReadUnitTargetEntity, { eager: true })
	public eagerTarget!: Relation<RelationReadUnitTargetEntity>;

	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ManyToOne(() => RelationReadUnitImageEntity)
	public image!: Relation<RelationReadUnitImageEntity>;

	@OneToOne(() => RelationReadUnitTargetEntity)
	@JoinColumn()
	public ownedTarget!: Relation<RelationReadUnitTargetEntity>;

	@ManyToOne(() => RelationReadUnitPairEntity)
	@JoinColumn([
		{ name: "pairCode", referencedColumnName: "code" },
		{ name: "pairRegion", referencedColumnName: "region" },
	])
	public pair!: Relation<RelationReadUnitPairEntity>;

	@ManyToOne(() => RelationReadUnitSoftTargetEntity)
	public softTarget!: Relation<RelationReadUnitSoftTargetEntity>;

	@ManyToOne(() => RelationReadUnitTargetEntity)
	public target!: Relation<RelationReadUnitTargetEntity>;
}

@Entity("relation_read_unit_children")
class RelationReadUnitChildEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ManyToOne(() => RelationReadUnitRowEntity, (row: RelationReadUnitRowEntity) => row.children)
	public row!: Relation<RelationReadUnitRowEntity>;
}

@Entity("relation_read_unit_ledger")
class RelationReadUnitLedgerEntity {
	@PrimaryColumn({ type: "datetime" })
	public createdAt!: Date;

	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@ManyToOne(() => RelationReadUnitTargetEntity)
	public target!: Relation<RelationReadUnitTargetEntity>;
}

@Entity("relation_read_unit_days")
class RelationReadUnitDayEntity {
	@PrimaryColumn({ type: "date" })
	public day!: string;

	@ManyToOne(() => RelationReadUnitTargetEntity)
	public target!: Relation<RelationReadUnitTargetEntity>;
}

const reference = (include: Record<string, unknown>, key?: string): never => ({ load: { include, relationLoadStrategy: "join" }, reference: { key, shape: EApiControllerRelationReferenceShape.OBJECT } }) as never;

describe("ApiRouteResponseRelationRead", () => {
	const dataSource: DataSource = new DataSource({ database: ":memory:", entities: [RelationReadUnitAssetEntity, RelationReadUnitChildEntity, RelationReadUnitDayEntity, RelationReadUnitImageEntity, RelationReadUnitLedgerEntity, RelationReadUnitPairEntity, RelationReadUnitRowEntity, RelationReadUnitSoftTargetEntity, RelationReadUnitTargetEntity], synchronize: true, type: "better-sqlite3" });

	beforeAll(async () => {
		await dataSource.initialize();
	});

	afterAll(async () => {
		await dataSource.destroy();
	});

	it("reads a many-to-one and an owning one-to-one reference on the referenced key from join columns", () => {
		const read = ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitRowEntity), reference({ ownedTarget: true, target: true }));

		expect(read).toEqual({
			properties: { loadRelationIds: { disableMixedMap: true, relations: ["ownedTarget", "target"] }, relationLoadStrategy: "join", relations: {} },
			referenceRelations: ["ownedTarget", "target"],
		});
	});

	it("reads a composite join on one of its referenced columns from join columns", () => {
		expect(ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitRowEntity), reference({ pair: true }, "code")).referenceRelations).toEqual(["pair"]);
	});

	it.each([undefined, "id"])("reads the reference of a composite primary key from join columns that reference every key column, for key %s", (key?: string) => {
		expect(ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitRowEntity), reference({ pair: true }, key)).referenceRelations).toEqual(["pair"]);
	});

	it("keeps the join for a target in a single-table hierarchy, whose join leaves a row of another subtype out", () => {
		const repository = dataSource.getRepository(RelationReadUnitRowEntity);

		for (const include of [{ image: true }, { asset: true }]) {
			expect(ApiRouteResponseRelationRead(repository, reference(include))).toEqual({ properties: { relationLoadStrategy: "join", relations: include }, referenceRelations: [] });
		}
	});

	it("keeps the join for a key the join columns do not reference, and for eager, soft-deletable, to-many and nested includes", () => {
		const repository = dataSource.getRepository(RelationReadUnitRowEntity);

		for (const [include, key] of [
			[{ target: true }, "code"],
			[{ eagerTarget: true }, undefined],
			[{ softTarget: true }, undefined],
			[{ children: true }, undefined],
			[{ target: { id: true } }, undefined],
		] as Array<[Record<string, unknown>, string | undefined]>) {
			expect(ApiRouteResponseRelationRead(repository, reference(include, key))).toEqual({ properties: { relationLoadStrategy: "join", relations: include }, referenceRelations: [] });
		}
	});

	it("loads the other includes as configured next to a join column reference", () => {
		const read = ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitRowEntity), reference({ children: true, target: true }));

		expect(read.properties.relations).toEqual({ children: true });
		expect(read.referenceRelations).toEqual(["target"]);
	});

	it("keeps the join for an entity whose primary key has a date-time column, which TypeORM maps back to its rows by a millisecond Date", () => {
		expect(ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitLedgerEntity), reference({ target: true }))).toEqual({ properties: { relationLoadStrategy: "join", relations: { target: true } }, referenceRelations: [] });
	});

	it("reads the reference from join columns for an entity keyed by a calendar date", () => {
		expect(ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitDayEntity), reference({ target: true })).referenceRelations).toEqual(["target"]);
	});

	it("keeps the configured load of a route without a reference", () => {
		expect(ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitRowEntity), { load: { include: { target: true } } } as never)).toEqual({ properties: { relationLoadStrategy: undefined, relations: { target: true } }, referenceRelations: [] });
	});

	it("keeps the configured load when the repository or its metadata is unavailable", () => {
		const config = reference({ target: true });

		expect(ApiRouteResponseRelationRead(undefined, config)).toEqual({ properties: { relationLoadStrategy: "join", relations: { target: true } }, referenceRelations: [] });
		expect(ApiRouteResponseRelationRead(dataSource.getRepository(RelationReadUnitRowEntity), undefined)).toEqual({ properties: { relationLoadStrategy: undefined, relations: undefined }, referenceRelations: [] });
	});
});
