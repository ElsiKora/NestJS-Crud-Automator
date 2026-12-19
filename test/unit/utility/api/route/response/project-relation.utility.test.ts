import "reflect-metadata";

import { EApiControllerRelationReferenceShape, EApiRouteType } from "@enum/decorator/api";
import { ApiRouteProjectRelationResponse } from "@utility/api/route/response/project-relation.utility";
import { Column, Entity, ManyToMany, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn, type Relation } from "typeorm";
import { describe, expect, it } from "vitest";

@Entity("project_relation_with_items")
class EntityWithItemsColumn {
	@Column({ type: "simple-json" })
	public items!: Array<string>;

	@PrimaryColumn({ type: "varchar" })
	public id!: string;
}

@Entity("project_relation_ledgers")
class ProjectRelationLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	public id!: string;

	@PrimaryColumn({ type: "varchar" })
	public createdAt!: string;

	@Column({ type: "varchar" })
	public amount!: string;
}

@Entity("project_relation_accounts")
class ProjectRelationAccountEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@Column({ type: "varchar" })
	public name!: string;
}

@Entity("project_relation_entries")
class ProjectRelationEntryEntity {
	@ManyToOne(() => ProjectRelationAccountEntity)
	public account!: Relation<ProjectRelationAccountEntity>;

	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ManyToOne(() => ProjectRelationLedgerEntity)
	public ledger!: Relation<ProjectRelationLedgerEntity> | null;

	@ManyToMany(() => ProjectRelationLedgerEntity)
	public ledgers!: Array<ProjectRelationLedgerEntity>;
}

const buildConfig = (shape: EApiControllerRelationReferenceShape, key?: string): never =>
	({
		load: { include: { children: true, owner: true } },
		reference: { key, shape },
	}) as never;

describe("ApiRouteProjectRelationResponse", () => {
	describe("the primary key reference", () => {
		const config = (shape: EApiControllerRelationReferenceShape, key?: string): never => ({ load: { include: { account: true, ledger: true, ledgers: true } }, reference: { key, shape } }) as never;
		const row = (): Record<string, unknown> => ({
			account: { id: "a1", name: "Account" },
			id: "e1",
			ledger: { amount: "10", createdAt: "2026-12-18T00:00:00.000Z", id: "l1" },
			ledgers: [{ amount: "20", createdAt: "2026-12-18T00:00:01.000Z", id: "l2" }, null],
		});

		it.each([undefined, "id"])("sends every primary key column of a composite target and { id } of a target keyed by id, for key %s", (key?: string) => {
			expect(ApiRouteProjectRelationResponse(config(EApiControllerRelationReferenceShape.OBJECT, key), row(), EApiRouteType.GET, ProjectRelationEntryEntity)).toEqual({
				account: { id: "a1" },
				id: "e1",
				ledger: { createdAt: "2026-12-18T00:00:00.000Z", id: "l1" },
				ledgers: [{ createdAt: "2026-12-18T00:00:01.000Z", id: "l2" }, null],
			});
		});

		it("keeps a null to-one relation null", () => {
			expect(ApiRouteProjectRelationResponse(config(EApiControllerRelationReferenceShape.OBJECT), { ...row(), ledger: null }, EApiRouteType.GET, ProjectRelationEntryEntity)).toMatchObject({ ledger: null });
		});

		it("sends only the configured key other than id", () => {
			expect(ApiRouteProjectRelationResponse(config(EApiControllerRelationReferenceShape.OBJECT, "createdAt"), { id: "e1", ledger: { amount: "10", createdAt: "t", id: "l1" } }, EApiRouteType.GET, ProjectRelationEntryEntity)).toEqual({ id: "e1", ledger: { createdAt: "t" } });
		});

		it("sends id without the route entity", () => {
			expect(ApiRouteProjectRelationResponse(config(EApiControllerRelationReferenceShape.OBJECT), { id: "e1", ledger: { createdAt: "t", id: "l1" } })).toEqual({ id: "e1", ledger: { id: "l1" } });
		});
	});

	describe("to-many relations", () => {
		it("projects every array element into an object reference", () => {
			const response = {
				children: [
					{ id: "first", name: "a" },
					{ id: "second", name: "b" },
				],
				id: "parent",
			};

			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), response)).toEqual({ children: [{ id: "first" }, { id: "second" }], id: "parent" });
		});

		it("projects every array element into a scalar reference", () => {
			const response = { children: [{ id: "first" }, { id: "second" }], id: "parent" };

			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.SCALAR), response)).toEqual({ children: ["first", "second"], id: "parent" });
		});

		it("uses the configured reference key for array elements", () => {
			const response = { children: [{ code: "c-1", id: "first" }] };

			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT, "code"), response)).toEqual({ children: [{ code: "c-1" }] });
			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.SCALAR, "code"), { children: [{ code: "c-1", id: "first" }] })).toEqual({ children: ["c-1"] });
		});

		it("keeps empty arrays", () => {
			for (const shape of [EApiControllerRelationReferenceShape.OBJECT, EApiControllerRelationReferenceShape.SCALAR]) {
				expect(ApiRouteProjectRelationResponse(buildConfig(shape), { children: [] })).toEqual({ children: [] });
			}
		});

		it("leaves null and non-object elements unchanged, as for to-one values", () => {
			const children: Array<unknown> = [null, undefined, "already-scalar", { id: "first" }];

			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), { children })).toEqual({ children: [null, undefined, "already-scalar", { id: "first" }] });
			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.SCALAR), { children })).toEqual({ children: [null, undefined, "already-scalar", "first"] });
		});

		it("does not mutate the loaded relation array", () => {
			const child: { id: string; name: string } = { id: "first", name: "a" };
			const children: Array<{ id: string; name: string }> = [child];

			ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), { children });

			expect(children).toEqual([{ id: "first", name: "a" }]);
			expect(children[0]).toBe(child);
		});

		it("projects array relations on array and get-list responses", () => {
			const config: never = buildConfig(EApiControllerRelationReferenceShape.SCALAR);

			expect(ApiRouteProjectRelationResponse(config, [{ children: [{ id: "first" }] }])).toEqual([{ children: ["first"] }]);
			expect(ApiRouteProjectRelationResponse(config, { items: [{ children: [{ id: "first" }] }], totalCount: 1 }, EApiRouteType.GET_LIST)).toEqual({ items: [{ children: ["first"] }], totalCount: 1 });
		});

		it("is stable when an already projected response is projected again", () => {
			const objectResponse: unknown = ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), { children: [{ id: "first", name: "a" }] });
			const scalarResponse: unknown = ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.SCALAR), { children: [{ id: "first" }] });

			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), objectResponse)).toEqual({ children: [{ id: "first" }] });
			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.SCALAR), scalarResponse)).toEqual({ children: ["first"] });
		});
	});

	describe("to-one relations", () => {
		it("projects a loaded object into an object reference", () => {
			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), { owner: { id: "owner", name: "a" } })).toEqual({ owner: { id: "owner" } });
		});

		it("projects a loaded object into a scalar reference", () => {
			expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.SCALAR), { owner: { id: "owner", name: "a" } })).toEqual({ owner: "owner" });
		});

		it("leaves null, scalar and absent relation values untouched", () => {
			const response: Record<string, unknown> = { children: "already-scalar", owner: null };

			ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), response);

			expect(response).toStrictEqual({ children: "already-scalar", owner: null });

			const absent: Record<string, unknown> = { id: "parent" };

			ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), absent);

			expect(Object.keys(absent)).toEqual(["id"]);
		});
	});

	it("returns the same response reference without cloning", () => {
		const response = { children: [{ id: "first" }], owner: { id: "owner" } };

		expect(ApiRouteProjectRelationResponse(buildConfig(EApiControllerRelationReferenceShape.OBJECT), response)).toBe(response);
	});

	describe("items property", () => {
		const buildItemsConfig = (shape: EApiControllerRelationReferenceShape): never =>
			({
				load: { include: { items: true, owner: true } },
				reference: { shape },
			}) as never;

		it.each([EApiRouteType.CREATE, EApiRouteType.GET, EApiRouteType.PARTIAL_UPDATE, EApiRouteType.UPDATE])("projects the entity owning an items column on route %s", (routeType: EApiRouteType) => {
			const response = { items: ["x", "y"], owner: { id: "owner", secret: "s" } };

			expect(ApiRouteProjectRelationResponse({ load: { include: { owner: true } }, reference: { shape: EApiControllerRelationReferenceShape.OBJECT } } as never, response, routeType)).toEqual({ items: ["x", "y"], owner: { id: "owner" } });
		});

		it.each([EApiRouteType.CREATE, EApiRouteType.GET, EApiRouteType.PARTIAL_UPDATE, EApiRouteType.UPDATE])("projects an items relation of the entity on route %s", (routeType: EApiRouteType) => {
			expect(ApiRouteProjectRelationResponse(buildItemsConfig(EApiControllerRelationReferenceShape.OBJECT), { items: [{ id: "first", secret: "s" }], owner: { id: "owner", secret: "s" } }, routeType)).toEqual({ items: [{ id: "first" }], owner: { id: "owner" } });
			expect(ApiRouteProjectRelationResponse(buildItemsConfig(EApiControllerRelationReferenceShape.SCALAR), { items: [{ id: "first", secret: "s" }], owner: { id: "owner", secret: "s" } }, routeType)).toEqual({ items: ["first"], owner: "owner" });
		});

		it("reads items as the list envelope on an undeclared route type when the entity has no items property", () => {
			class EntityWithoutItems {}

			const response = { items: [{ owner: { id: "owner", secret: "s" } }], totalCount: 1 };

			expect(ApiRouteProjectRelationResponse(buildItemsConfig(EApiControllerRelationReferenceShape.OBJECT), response, undefined, EntityWithoutItems)).toEqual({ items: [{ owner: { id: "owner" } }], totalCount: 1 });
		});

		it("reads items as the entity property on an undeclared route type when the entity owns it", () => {
			const response = { items: [{ id: "first", secret: "s" }], owner: { id: "owner", secret: "s" } };

			expect(ApiRouteProjectRelationResponse(buildItemsConfig(EApiControllerRelationReferenceShape.SCALAR), response, undefined, EntityWithItemsColumn)).toEqual({ items: ["first"], owner: "owner" });
		});

		it("does not read items as the list envelope on a declared non-list route type", () => {
			const response = { items: [{ owner: { id: "owner", secret: "s" } }], totalCount: 1 };

			expect(ApiRouteProjectRelationResponse({ load: { include: { owner: true } }, reference: { shape: EApiControllerRelationReferenceShape.OBJECT } } as never, response, EApiRouteType.GET)).toEqual({ items: [{ owner: { id: "owner", secret: "s" } }], totalCount: 1 });
		});

		it("reads items as the list envelope only on GET_LIST", () => {
			const buildList = (): unknown => ({ items: [{ items: [{ id: "nested", secret: "s" }], owner: { id: "owner", secret: "s" } }], totalCount: 1 });

			expect(ApiRouteProjectRelationResponse(buildItemsConfig(EApiControllerRelationReferenceShape.OBJECT), buildList(), EApiRouteType.GET_LIST)).toEqual({ items: [{ items: [{ id: "nested" }], owner: { id: "owner" } }], totalCount: 1 });
			expect(ApiRouteProjectRelationResponse(buildItemsConfig(EApiControllerRelationReferenceShape.SCALAR), buildList(), EApiRouteType.GET_LIST)).toEqual({ items: [{ items: ["nested"], owner: "owner" }], totalCount: 1 });
		});
	});
});
