import "reflect-metadata";

import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerGetListQueryPlanOrderEntry } from "@interface/class/api/controller/get-list/query";
import type { IApiEntity } from "@interface/entity";
import type { TApiControllerGetListQueryCompiledPlan } from "@type/class/api/controller/get-list/compiled/plan.type";
import type { TApiFunctionGetManyProperties } from "@type/decorator/api/function";

import { ApiControllerGeneratedExactOrderCapture } from "@class/api/controller/generated/exact-order-capture.class";
import { ApiControllerGeneratedGetManyContract } from "@class/api/controller/generated/get-many-contract.class";
import { ApiControllerGetListCursorRuntime } from "@class/api/controller/get-list/cursor/runtime.class";
import { ApiControllerGetListQueryPlanCompiler, ApiControllerGetListQueryRuntime } from "@class/api/controller/get-list/query";
import { EApiControllerGetListQueryPaginationMode, EApiControllerGetListQueryUnlistedFields, EApiControllerRequestTarget } from "@enum/decorator/api";
import { EFilterOrderDirection } from "@enum/filter";
import { CompositeTimestampCursorQueryEntity, CompositeUnsetPrecisionCursorQueryEntity, CursorQueryController } from "@test/unit/class/api/controller/get-list/query/fixture";
import { GenerateEntityInformation } from "@utility/generate-entity-information.utility";
import { describe, expect, it, vi } from "vitest";

type TExactRow = { createdAt: Date; id: string };
type TRawOperator = { _getSql?: (alias: string) => string; _objectLiteralParameters?: Record<string, unknown>; _type: string; _value: unknown };

const ID_A: string = "00000000-0000-4000-8000-000000000001";
const ID_B: string = "00000000-0000-4000-8000-000000000002";
const ID_C: string = "00000000-0000-4000-8000-000000000003";
// Two rows that a JS Date reads as one millisecond.
const ROWS: ReadonlyArray<{ exact: string; row: TExactRow }> = [
	{ exact: "2026-01-01T12:00:00.123900Z", row: { createdAt: new Date("2026-01-01T12:00:00.123Z"), id: ID_A } },
	{ exact: "2026-01-01T12:00:00.123400Z", row: { createdAt: new Date("2026-01-01T12:00:00.123Z"), id: ID_C } },
	{ exact: "2026-01-01T12:00:00.123400Z", row: { createdAt: new Date("2026-01-01T12:00:00.123Z"), id: ID_B } },
];

const compilePlan = (entity: typeof CompositeTimestampCursorQueryEntity | typeof CompositeUnsetPrecisionCursorQueryEntity): TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR> => {
	const metadata: IApiEntity<IApiBaseEntity> = GenerateEntityInformation<IApiBaseEntity>(entity as unknown as IApiBaseEntity);
	const routeConfig = {
		request: {
			[EApiControllerRequestTarget.QUERY]: {
				order: {
					fields: {},
					tieBreakers: [
						{ direction: EFilterOrderDirection.DESC, field: "createdAt" },
						{ direction: EFilterOrderDirection.DESC, field: "id" },
					],
					unlistedFields: EApiControllerGetListQueryUnlistedFields.REJECT,
				},
				pagination: { mode: EApiControllerGetListQueryPaginationMode.CURSOR },
			},
		},
	};

	return ApiControllerGetListQueryPlanCompiler.compile(CursorQueryController, entity, metadata, routeConfig as never) as TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR>;
};

/**
 * Reads a window the way the built-in getMany does: it records the exact text of every row it read into the window capture.
 * @param {ReadonlyArray<{ exact: string; row: TExactRow }>} rows - Rows the statement reads, with their exact text
 * @returns {Array<TExactRow>} The rows
 */
const readWindow = (rows: ReadonlyArray<{ exact: string; row: TExactRow }>): Array<TExactRow> => {
	ApiControllerGeneratedGetManyContract.getExactOrderCapture()?.record(rows.map(({ exact }: { exact: string; row: TExactRow }): ReadonlyArray<string> => [exact]));

	return rows.map(({ row }: { exact: string; row: TExactRow }): TExactRow => ({ ...row }));
};

const execute = async (plan: TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR>, run: (properties: TApiFunctionGetManyProperties<IApiBaseEntity>) => Promise<Array<TExactRow>>, cursor?: { direction: "after" | "before"; value: string }) => {
	const parsed = ApiControllerGetListQueryRuntime.parse({ limit: 2 }, plan);
	const order: ReadonlyArray<IApiControllerGetListQueryPlanOrderEntry> = parsed.order ?? [];

	if (!parsed.ast) {
		throw new Error("Expected a compiled cursor AST");
	}

	const contextHash: string = ApiControllerGetListCursorRuntime.createContextHash("exact-items", undefined, plan, parsed.ast, order);

	return {
		contextHash,
		result: await ApiControllerGetListCursorRuntime.execute({
			baseProperties: { where: {} },
			contextHash,
			...(cursor ? { cursor: cursor.value, direction: cursor.direction } : {}),
			limit: 2,
			onBeforeQuery: vi.fn(),
			order,
			plan,
			run: run as never,
			validateStorageValue: (): void => undefined,
		}),
	};
};

const decode = (cursor: null | string): { c: string; v: number; values: Array<unknown> } => JSON.parse(Buffer.from(String(cursor), "base64url").toString("utf8")) as { c: string; v: number; values: Array<unknown> };
const encode = (payload: { c: string; v: number; values: Array<unknown> }): string => Buffer.from(JSON.stringify({ v: payload.v, c: payload.c, values: payload.values }), "utf8").toString("base64url");

describe("ApiControllerGetListCursorRuntime over a microsecond timestamptz", () => {
	const exactPlan = compilePlan(CompositeUnsetPrecisionCursorQueryEntity);

	it("encodes the boundary from the exact text its window statement read, not from the Date", async () => {
		const run = vi.fn(async (): Promise<Array<TExactRow>> => readWindow(ROWS));
		const { contextHash, result } = await execute(exactPlan, run);

		expect(result.items.map((item: object): string => (item as TExactRow).id)).toEqual([ID_A, ID_C]);
		expect(decode(result.nextCursor)).toEqual({ c: contextHash, v: 1, values: ["2026-01-01T12:00:00.123400Z", ID_C] });
	});

	it("seeks each predicate as a bound timestamptz cast of the exact text and probes without a capture", async () => {
		const first = await execute(exactPlan, async (): Promise<Array<TExactRow>> => readWindow(ROWS));
		const captures: Array<ApiControllerGeneratedExactOrderCapture | undefined> = [];
		const run = vi.fn(async (_properties: TApiFunctionGetManyProperties<IApiBaseEntity>): Promise<Array<TExactRow>> => {
			const capture: ApiControllerGeneratedExactOrderCapture | undefined = ApiControllerGeneratedGetManyContract.getExactOrderCapture();

			captures.push(capture);

			return capture ? readWindow(ROWS.slice(2)) : [];
		});

		await execute(exactPlan, run, { direction: "after", value: String(first.result.nextCursor) });

		const mainWhere = run.mock.calls[0]?.[0]?.where as unknown as Array<Record<string, TRawOperator>>;
		const probeWhere = run.mock.calls[1]?.[0]?.where as unknown as Array<Record<string, TRawOperator>>;
		const readParts = (operator: TRawOperator | undefined): Array<TRawOperator> => operator?._value as Array<TRawOperator>;
		const readSql = (operator: TRawOperator | undefined): Array<string | undefined> => readParts(operator).map((part: TRawOperator): string | undefined => part._getSql?.('"Item"."createdAt"'));
		const parts: Array<TRawOperator> = [...readParts(mainWhere[0]?.createdAt), ...readParts(mainWhere[1]?.createdAt)];

		expect(captures[0]?.fields).toEqual(["createdAt"]);
		expect(captures[1]).toBeUndefined();
		expect(mainWhere[0]?.createdAt?._type).toBe("and");
		expect(mainWhere[1]?.createdAt?._type).toBe("and");
		// The inclusive bound stands in every branch, and every comparison of the field binds one parameter.
		expect(readSql(mainWhere[0]?.createdAt)).toEqual(['"Item"."createdAt" < CAST(:crud_automator_cursor_exact_0 AS timestamptz)', '"Item"."createdAt" <= CAST(:crud_automator_cursor_exact_0 AS timestamptz)']);
		expect(readSql(mainWhere[1]?.createdAt)).toEqual(['"Item"."createdAt" = CAST(:crud_automator_cursor_exact_0 AS timestamptz)', '"Item"."createdAt" <= CAST(:crud_automator_cursor_exact_0 AS timestamptz)']);
		expect(readSql(probeWhere[0]?.createdAt)).toEqual(['"Item"."createdAt" > CAST(:crud_automator_cursor_exact_0 AS timestamptz)', '"Item"."createdAt" >= CAST(:crud_automator_cursor_exact_0 AS timestamptz)']);
		expect(readSql(probeWhere[1]?.createdAt)).toEqual(['"Item"."createdAt" = CAST(:crud_automator_cursor_exact_0 AS timestamptz)', '"Item"."createdAt" >= CAST(:crud_automator_cursor_exact_0 AS timestamptz)']);
		expect(parts.map((part: TRawOperator): unknown => part._objectLiteralParameters)).toEqual(parts.map((): unknown => ({ crud_automator_cursor_exact_0: "2026-01-01T12:00:00.123400Z" })));
		expect(mainWhere[1]?.id?._type).toBe("lessThan");
	});

	it.each([
		["millisecond text", "2026-01-01T12:00:00.123Z"],
		["seven fractional digits", "2026-01-01T12:00:00.1234000Z"],
		["an offset", "2026-01-01T12:00:00.123400+00:00"],
		["an impossible date", "2026-02-30T12:00:00.123400Z"],
		["year zero", "0000-01-01T00:00:00.000000Z"],
		["a number", 1_767_268_800_123],
	])("rejects %s as an exact token value before any read", async (_label, value) => {
		const first = await execute(exactPlan, async (): Promise<Array<TExactRow>> => readWindow(ROWS));
		const payload = decode(first.result.nextCursor);
		const run = vi.fn(async (): Promise<Array<TExactRow>> => []);

		payload.values[0] = value;

		await expect(execute(exactPlan, run, { direction: "after", value: encode(payload) })).rejects.toThrow("CURSOR_NOT_VALID");
		expect(run).not.toHaveBeenCalled();
	});

	it("fails as an internal contract error when the window read no exact values", async () => {
		await expect(execute(exactPlan, async (): Promise<Array<TExactRow>> => ROWS.map(({ row }: { exact: string; row: TExactRow }): TExactRow => ({ ...row })))).rejects.toThrow("did not record its exact order values");
	});

	it("fails as an internal contract error when the window returns an item its statement did not read", async () => {
		// The unread item is the last of the window, so its values would become the next cursor.
		await expect(
			execute(exactPlan, async (): Promise<Array<TExactRow>> => {
				const [first, overflow] = readWindow(ROWS.slice(0, 2));

				return [first as TExactRow, { createdAt: new Date("2026-01-01T12:00:00.123Z"), id: ID_B }, overflow as TExactRow];
			}),
		).rejects.toThrow("returned 3 items but its statement read 2");
	});

	it("fails as an internal contract error when an AFTER getMany subscriber drops a row of the window", async () => {
		// getMany records the statement's rows before AFTER subscribers run; the subscriber then drops one.
		await expect(execute(exactPlan, async (): Promise<Array<TExactRow>> => readWindow(ROWS).slice(1))).rejects.toThrow("returned 2 items but its statement read 3");
	});

	it("fails as an internal contract error when an AFTER getMany subscriber moves a row of another millisecond onto a cursor position", async () => {
		const rows: ReadonlyArray<{ exact: string; row: TExactRow }> = [ROWS[0] as { exact: string; row: TExactRow }, { exact: "2026-01-01T12:00:00.122100Z", row: { createdAt: new Date("2026-01-01T12:00:00.122Z"), id: ID_B } }, { exact: "2026-01-01T12:00:00.121100Z", row: { createdAt: new Date("2026-01-01T12:00:00.121Z"), id: ID_C } }];

		await expect(
			execute(exactPlan, async (): Promise<Array<TExactRow>> => {
				const [first, ...rest] = readWindow(rows);

				// The rotation puts the third row of the statement at the window's last position, which becomes the next cursor.
				return [...rest, first as TExactRow];
			}),
		).rejects.toThrow("a function subscriber replaced or moved a row");
	});

	it("keeps a millisecond timestamptz on the Date path without a capture", async () => {
		const captures: Array<ApiControllerGeneratedExactOrderCapture | undefined> = [];
		const { result } = await execute(compilePlan(CompositeTimestampCursorQueryEntity), async (): Promise<Array<TExactRow>> => {
			captures.push(ApiControllerGeneratedGetManyContract.getExactOrderCapture());

			return ROWS.map(({ row }: { exact: string; row: TExactRow }): TExactRow => ({ ...row }));
		});

		expect(captures).toEqual([undefined]);
		expect(decode(result.nextCursor).values).toEqual(["2026-01-01T12:00:00.123Z", ID_C]);
	});
});

describe("ApiControllerGeneratedExactOrderCapture", () => {
	it("records the window values once", () => {
		const capture: ApiControllerGeneratedExactOrderCapture = new ApiControllerGeneratedExactOrderCapture(["createdAt"]);

		const item: { createdAt: Date } = { createdAt: new Date("2026-01-01T12:00:00.123Z") };

		expect(() => capture.read(0, item)).toThrow("did not record its exact order values");

		capture.record([["2026-01-01T12:00:00.123900Z"]]);

		expect(capture.read(0, item)).toEqual(["2026-01-01T12:00:00.123900Z"]);
		expect(() => capture.read(1, item)).toThrow("returned an item its statement did not read");
		expect(() => capture.read(0, { createdAt: new Date("2026-01-01T12:00:00.124Z") })).toThrow("a function subscriber replaced or moved a row");
		expect(() => capture.assertWindow(2)).toThrow("returned 2 items but its statement read 1");
		expect(() => capture.record([])).toThrow("recorded its exact order values twice");
	});

	it("asks for an active cursor session before a window can capture", () => {
		expect(() => ApiControllerGeneratedGetManyContract.runWindow(undefined, async (): Promise<void> => undefined, new ApiControllerGeneratedExactOrderCapture(["createdAt"]))).toThrow("need an active cursor session");
	});
});
