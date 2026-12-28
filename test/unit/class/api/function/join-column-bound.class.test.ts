import type { IApiSubqueryRawBound } from "@interface/class/api/subquery";
import type { EntityMetadata, FindOperator } from "typeorm";

import { ApiFunctionJoinColumnBound } from "@class/api/function/join-column-bound.class";
import { ApiSubqueryRaw } from "@class/api/subquery";
import { JoinBoundAccountEntity } from "@test/unit/class/api/function/fixture/join-bound-account.entity";
import { JoinBoundArchivedTransactionEntity } from "@test/unit/class/api/function/fixture/join-bound-archived-transaction.entity";
import { JoinBoundEntryEntity } from "@test/unit/class/api/function/fixture/join-bound-entry.entity";
import { JoinBoundLedgerEntity } from "@test/unit/class/api/function/fixture/join-bound-ledger.entity";
import { JoinBoundMismatchEntity } from "@test/unit/class/api/function/fixture/join-bound-mismatch.entity";
import { JoinBoundRequiredEntryEntity } from "@test/unit/class/api/function/fixture/join-bound-required-entry.entity";
import { JoinBoundTransactionEntity } from "@test/unit/class/api/function/fixture/join-bound-transaction.entity";
import { And, Between, DataSource, Equal, In, IsNull, LessThan, Like, MoreThanOrEqual, Not, Or } from "typeorm";
import { beforeAll, describe, expect, it, vi } from "vitest";

const DAY_START: Date = new Date("2026-01-02T00:00:00.000Z");
const DAY_END: Date = new Date("2026-01-03T00:00:00.000Z");

describe("ApiFunctionJoinColumnBound", () => {
	let metadata: EntityMetadata;
	let mismatchMetadata: EntityMetadata;
	let requiredMetadata: EntityMetadata;

	beforeAll(async () => {
		const dataSource: DataSource = new DataSource({ entities: [JoinBoundAccountEntity, JoinBoundArchivedTransactionEntity, JoinBoundEntryEntity, JoinBoundLedgerEntity, JoinBoundMismatchEntity, JoinBoundRequiredEntryEntity, JoinBoundTransactionEntity], type: "postgres" });

		// Metadata is all the propagation reads; the tests never connect.
		await (dataSource as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();
		metadata = dataSource.getMetadata(JoinBoundEntryEntity);
		mismatchMetadata = dataSource.getMetadata(JoinBoundMismatchEntity);
		requiredMetadata = dataSource.getMetadata(JoinBoundRequiredEntryEntity);
	});

	it("copies a range of a join column onto the joined column it references, holding also when no row joins", () => {
		const range: FindOperator<Date> = Between(DAY_START, DAY_END);

		expect(ApiFunctionJoinColumnBound.propagate(metadata, { transaction: { state: "posted" }, transactionCreatedAt: range })).toEqual({ transaction: { createdAt: Or(range, IsNull()), state: "posted" }, transactionCreatedAt: range });
	});

	it("copies a plain value, an IN, an order comparison and an AND of them", () => {
		const day: Date = new Date("2026-01-02T10:00:00.000Z");
		const bounds: ReadonlyArray<[unknown, FindOperator<unknown>]> = [
			[day, Equal(day)],
			[In([DAY_START, DAY_END]), In([DAY_START, DAY_END])],
			[MoreThanOrEqual(DAY_START), MoreThanOrEqual(DAY_START)],
			[And(MoreThanOrEqual(DAY_START), LessThan(DAY_END)), And(MoreThanOrEqual(DAY_START), LessThan(DAY_END))],
		];

		for (const [bound, copied] of bounds) {
			expect(ApiFunctionJoinColumnBound.propagate(metadata, { transaction: { state: "posted" }, transactionCreatedAt: bound })).toEqual({ transaction: { createdAt: Or(copied, IsNull()), state: "posted" }, transactionCreatedAt: bound });
		}
	});

	it("ANDs the copy with what the where already says of the referenced column", () => {
		const own: FindOperator<Date> = LessThan(DAY_END);

		expect(ApiFunctionJoinColumnBound.propagate(metadata, { transaction: { createdAt: own }, transactionCreatedAt: DAY_START })).toEqual({ transaction: { createdAt: And(own, Or(Equal(DAY_START), IsNull())) }, transactionCreatedAt: DAY_START });
	});

	it("copies nothing that compares with more than constants or that may hold for a missing value", () => {
		for (const condition of [Not(DAY_START), IsNull(), Like("2026%"), ApiSubqueryRaw.create((alias: string): string => `${alias} > now()`, {}), Or(Equal(DAY_START), IsNull()), null, undefined]) {
			const where: Record<string, unknown> = { transaction: { state: "posted" }, transactionCreatedAt: condition };

			expect(ApiFunctionJoinColumnBound.propagate(metadata, where)).toBe(where);
		}
	});

	it("copies a library raw that compares its column only with constants", () => {
		const bound: FindOperator<unknown> = ApiSubqueryRaw.createBound((alias: string): string => `${alias} >= :start`, { start: "2026-01-02" });

		expect(ApiFunctionJoinColumnBound.propagate(metadata, { transaction: { state: "posted" }, transactionCreatedAt: bound })).toEqual({ transaction: { createdAt: Or(bound, IsNull()), state: "posted" }, transactionCreatedAt: bound });
	});

	it("adds no join the where does not already make, and leaves a single-column relation and unmapped join columns alone", () => {
		for (const where of [{ transactionCreatedAt: Between(DAY_START, DAY_END) }, { account: { code: "main" }, accountId: "a" }, { mirror: { state: "posted" }, transactionCreatedAt: DAY_START, transactionId: "t" }]) {
			expect(ApiFunctionJoinColumnBound.propagate(metadata, where)).toBe(where);
		}
	});

	it.each([
		["a bound under a value transformer onto a column without one", "transformed", "transformedCreatedAt", Between(DAY_START, DAY_END)],
		["a text range under another collation", "ledger", "ledgerCode", Between("a", "m")],
		["a text range onto a column of another length", "longLedger", "longLedgerCode", Between("a", "m")],
	])("copies no bound between columns that store a value otherwise: %s", (_case: string, relation: string, column: string, bound: FindOperator<unknown>) => {
		const where: Record<string, unknown> = { [column]: bound, [relation]: { state: "posted" } };

		expect(ApiFunctionJoinColumnBound.propagate(mismatchMetadata, where)).toBe(where);
	});

	it("copies a text range between columns that store it the same way", () => {
		const range: FindOperator<string> = Between("a", "m");

		expect(ApiFunctionJoinColumnBound.propagate(mismatchMetadata, { sameLedger: { state: "posted" }, sameLedgerCode: range })).toEqual({ sameLedger: { code: Or(range, IsNull()), state: "posted" }, sameLedgerCode: range });
	});

	it("bounds each branch of an OR by its own conditions", () => {
		const where: Array<Record<string, unknown>> = [{ transaction: { state: "posted" }, transactionCreatedAt: DAY_START }, { transaction: { state: "pending" } }];
		const propagated: unknown = ApiFunctionJoinColumnBound.propagate(metadata, where);

		expect(propagated).toEqual([{ transaction: { createdAt: Or(Equal(DAY_START), IsNull()), state: "posted" }, transactionCreatedAt: DAY_START }, { transaction: { state: "pending" } }]);
		expect((propagated as Array<unknown>)[1]).toBe(where[1]);
	});

	it("bounds an INNER-joined relation in every branch of an OR, also in one that does not name it", () => {
		const range: FindOperator<Date> = Between(DAY_START, DAY_END);

		expect(
			ApiFunctionJoinColumnBound.propagate(requiredMetadata, [
				{ transaction: { state: "posted" }, transactionCreatedAt: range },
				{ id: "e", transactionCreatedAt: DAY_START },
			]),
		).toEqual([
			{ transaction: { createdAt: Or(range, IsNull()), state: "posted" }, transactionCreatedAt: range },
			{ id: "e", transaction: { createdAt: Or(Equal(DAY_START), IsNull()) }, transactionCreatedAt: DAY_START },
		]);
	});

	it("adds no bound to a branch that does not name the relation when one branch leaves it unbounded or none joins it", () => {
		const unbounded: Record<string, unknown> = { id: "e" };
		const bounded: Record<string, unknown> = { id: "f", transactionCreatedAt: DAY_START };
		const propagated: Array<unknown> = ApiFunctionJoinColumnBound.propagate(requiredMetadata, [{ transaction: { state: "posted" }, transactionCreatedAt: DAY_START }, unbounded, bounded]) as Array<unknown>;
		const unjoined: Array<Record<string, unknown>> = [bounded, { id: "g", transactionCreatedAt: DAY_START }];

		expect(propagated[1]).toBe(unbounded);
		expect(propagated[2]).toBe(bounded);
		expect(ApiFunctionJoinColumnBound.propagate(requiredMetadata, unjoined)).toBe(unjoined);
	});

	it("adds no bound to a relation condition without a defined key, for which TypeORM makes no join", () => {
		for (const condition of [{}, { state: undefined }]) {
			const where: Record<string, unknown> = { transaction: condition, transactionCreatedAt: DAY_START };

			expect(ApiFunctionJoinColumnBound.propagate(requiredMetadata, where)).toBe(where);
			expect((ApiFunctionJoinColumnBound.propagate(requiredMetadata, [where, { id: "e", transactionCreatedAt: DAY_START }]) as Array<unknown>)[0]).toBe(where);
		}
	});

	it("binds a value list only once: a branch that does not name the relation gets no copy of it", () => {
		const listed: Record<string, unknown> = { transactionId: And(In(["a", "b"]), Equal("a")) };
		const ranged: Record<string, unknown> = { transactionCreatedAt: DAY_START, transactionId: In(["a", "b"]) };

		expect((ApiFunctionJoinColumnBound.propagate(requiredMetadata, [{ transaction: { state: "posted" }, transactionId: "a" }, listed]) as Array<unknown>)[1]).toBe(listed);

		const policyList: Record<string, unknown> = { transactionId: ApiSubqueryRaw.createBound((alias: string): string => `${alias} IN (:...ids)`, { ids: ["a", "b"] }) };

		expect((ApiFunctionJoinColumnBound.propagate(requiredMetadata, [{ transaction: { state: "posted" }, transactionId: "a" }, policyList]) as Array<unknown>)[1]).toBe(policyList);
		expect((ApiFunctionJoinColumnBound.propagate(requiredMetadata, [{ transaction: { state: "posted" }, transactionCreatedAt: DAY_START }, ranged]) as Array<unknown>)[1]).toEqual({ ...ranged, transaction: { createdAt: Or(Equal(DAY_START), IsNull()) } });
	});

	it("leaves the other branches alone for a relation TypeORM joins with LEFT", () => {
		const optional: Record<string, unknown> = { id: "e", transactionCreatedAt: DAY_START };
		const archived: Record<string, unknown> = { archivedCreatedAt: DAY_START, id: "e" };
		const where: Array<Record<string, unknown>> = [{ archived: { state: "posted" }, archivedCreatedAt: DAY_START }, archived];

		expect((ApiFunctionJoinColumnBound.propagate(metadata, [{ transaction: { state: "posted" }, transactionCreatedAt: DAY_START }, optional]) as Array<unknown>)[1]).toBe(optional);
		expect((ApiFunctionJoinColumnBound.propagate(requiredMetadata, where) as Array<unknown>)[1]).toBe(archived);
		// A read that includes deleted rows joins the same relation with INNER.
		expect((ApiFunctionJoinColumnBound.propagate(requiredMetadata, where, true) as Array<unknown>)[1]).toEqual({ ...archived, archived: { createdAt: Or(Equal(DAY_START), IsNull()) } });
	});

	it("hands the bounds to a correlated subquery that starts at the relation, alone or in an AND", () => {
		const relation = metadata.findRelationWithPropertyPath("transaction");
		const bounded: FindOperator<unknown> = ApiSubqueryRaw.create((): string => "TRUE", {});
		const withBounds = vi.fn((_bounds: ReadonlyArray<IApiSubqueryRawBound>): FindOperator<unknown> => bounded);
		const exists: FindOperator<unknown> = ApiSubqueryRaw.createCorrelated((): string => "EXISTS (SELECT 1)", {}, { relation: relation!, withBounds });
		const range: FindOperator<Date> = Between(DAY_START, DAY_END);

		expect(ApiFunctionJoinColumnBound.propagate(metadata, { id: exists, transactionCreatedAt: range })).toEqual({ id: bounded, transactionCreatedAt: range });
		expect(withBounds).toHaveBeenCalledWith([{ column: relation?.inverseEntityMetadata.findColumnWithPropertyPath("createdAt"), condition: range }]);
		expect(ApiFunctionJoinColumnBound.propagate(metadata, { id: And(Equal("x"), exists), transactionCreatedAt: range })).toEqual({ id: And(Equal("x"), bounded), transactionCreatedAt: range });
	});

	it("leaves a correlated subquery of another relation and one with no bound alone", () => {
		const withBounds = vi.fn();
		const exists: FindOperator<unknown> = ApiSubqueryRaw.createCorrelated((): string => "EXISTS (SELECT 1)", {}, { relation: metadata.findRelationWithPropertyPath("mirror")!, withBounds });

		for (const where of [{ id: exists, transactionCreatedAt: DAY_START }, { id: exists }]) {
			expect(ApiFunctionJoinColumnBound.propagate(metadata, where)).toBe(where);
		}

		expect(withBounds).not.toHaveBeenCalled();
	});
});
