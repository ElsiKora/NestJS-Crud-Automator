import type { EntitySubscriberInterface } from "typeorm";
import type { TApiControllerGetListQueryCompiledOrderField } from "@type/class/api/controller/get-list/compiled/order-field.type";
import type { TApiControllerGetListQueryCompiledPlan } from "@type/class/api/controller/get-list/compiled/plan.type";
import type { Repository } from "typeorm";

import { ApiControllerGetListCursorDataSourceContract } from "@class/api/controller/get-list/cursor/data-source-contract.class";
import { EApiControllerGetListQueryPaginationMode, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType } from "@enum/decorator/api";
import { EFilterOrderDirection } from "@enum/filter";
import { CursorQueryEntity } from "@test/unit/class/api/controller/get-list/query/fixture/cursor.entity";
import { types } from "pg";
import { DataSource } from "typeorm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function createBigintStringPlan(): TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR> {
	const field: TApiControllerGetListQueryCompiledOrderField = {
		columnMode: "regular",
		columnType: "bigint",
		hasTransformer: false,
		isColumnArray: false,
		isEnabled: true,
		isNullable: false,
		isSelected: true,
		isUnsigned: false,
		metadata: { description: "generation", exampleValue: "1", format: EApiPropertyStringType.BIGINT_STRING, maxLength: 20, minLength: 1, pattern: "/^(?:0|-?[1-9]\\d*)$/", type: EApiPropertyDescribeType.STRING },
		path: "generation",
		type: EApiPropertyDescribeType.STRING,
	};

	return createStoragePlan(field);
}

function createPostgresTextParser(oid: number): (value: string) => unknown {
	if (oid === 16) {
		return (value: string): boolean => value === "t";
	}

	if (oid === 20 || oid === 1043 || oid === 2950) {
		return (value: string): string => value;
	}

	if (oid === 21 || oid === 23) {
		return (value: string): number => Number(value);
	}

	if (oid === 1184) {
		return types.getTypeParser(oid, "text");
	}

	return (value: string): string => value;
}

function createDriverRepository(type: string, field: TApiControllerGetListQueryCompiledOrderField, driver: object = {}, extra?: object): Repository<CursorQueryEntity> {
	const declaredType: unknown = field.columnType === "boolean-constructor" ? Boolean : field.columnType === "number-constructor" ? Number : field.columnType === "string-constructor" ? String : field.columnType;
	const columnMetadata = {
		isArray: field.isColumnArray,
		isNullable: field.isNullable,
		isSelect: field.isSelected,
		isVirtual: false,
		isVirtualProperty: false,
		length: "",
		precision: field.precision,
		propertyPath: field.path,
		scale: field.scale,
		transformer: field.hasTransformer ? {} : undefined,
		type: declaredType,
		unsigned: field.isUnsigned,
	};

	return {
		manager: {
			dataSource: {
				driver: {
					normalizeType: (column: { type?: unknown }): string => String(column.type ?? ""),
					...(type === "postgres" ? { postgres: { types: { getTypeParser: createPostgresTextParser } } } : {}),
					...driver,
				},
				options: { ...(extra === undefined ? {} : { extra }), type },
				subscribers: [],
			},
		},
		metadata: {
			afterLoadListeners: [],
			columns: [columnMetadata],
			primaryColumns: [columnMetadata],
			target: CursorQueryEntity,
		},
	} as unknown as Repository<CursorQueryEntity>;
}

function createTimestampField(columnType: string): TApiControllerGetListQueryCompiledOrderField {
	return {
		columnMode: "regular",
		columnType,
		hasTransformer: false,
		isColumnArray: false,
		isEnabled: true,
		isNullable: false,
		isSelected: true,
		isUnsigned: false,
		metadata: { format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE },
		path: "createdAt",
		precision: 3,
		type: EApiPropertyDescribeType.DATE,
	};
}

function createStoragePlan(field: TApiControllerGetListQueryCompiledOrderField): TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR> {
	const fieldName: string = field.path;

	return {
		controllerName: "StorageCursorController",
		filter: { fields: {}, isLegacy: false },
		order: {
			defaultOrder: [],
			fields: { [fieldName]: field },
			isLegacy: false,
			serverFields: { [fieldName]: field },
			tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: fieldName }],
		},
		pagination: { mode: EApiControllerGetListQueryPaginationMode.CURSOR },
		schemaName: "StorageCursorQueryDTO",
		signature: "storage-cursor-signature",
	};
}

describe("ApiControllerGetListCursorDataSourceContract", () => {
	let dataSource: DataSource;

	afterEach(async () => {
		if (dataSource.isInitialized) {
			await dataSource.destroy();
		}
	});

	beforeEach(async () => {
		dataSource = new DataSource({ database: ":memory:", entities: [CursorQueryEntity], synchronize: true, type: "better-sqlite3" });
		await dataSource.initialize();
	});

	it("rejects global and entity-applicable afterLoad subscribers before a cursor query", () => {
		const repository = dataSource.getRepository(CursorQueryEntity);
		const globalSubscriber: EntitySubscriberInterface<CursorQueryEntity> = { afterLoad: () => undefined };

		dataSource.subscribers.push(globalSubscriber);
		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository)).toThrow("applicable TypeORM afterLoad subscriber");

		dataSource.subscribers.length = 0;
		dataSource.subscribers.push({ afterLoad: () => undefined, listenTo: () => CursorQueryEntity });
		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository)).toThrow("applicable TypeORM afterLoad subscriber");
	});

	it("allows an afterLoad subscriber that explicitly targets another entity", () => {
		dataSource.subscribers.push({ afterLoad: () => undefined, listenTo: () => String });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(dataSource.getRepository(CursorQueryEntity))).not.toThrow();
	});

	it("requires the active driver to preserve BIGINT_STRING values without Number conversion", () => {
		const plan = createBigintStringPlan();
		const field = plan.order.serverFields.generation;

		if (!field) {
			throw new Error("Expected a bigint-string order field");
		}

		const postgresRepository = createDriverRepository("postgres", field, {
			postgres: {
				types: {
					getTypeParser:
						() =>
						(value: string): string =>
							value,
				},
			},
		});

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(postgresRepository, plan)).not.toThrow();

		const lossyOverride = createDriverRepository(
			"postgres",
			field,
			{
				postgres: {
					types: {
						getTypeParser:
							() =>
							(value: string): string =>
								value,
					},
				},
			},
			{
				types: {
					getTypeParser:
						() =>
						(value: string): number =>
							Number(value),
				},
			},
		);

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(lossyOverride, plan)).toThrow("custom PostgreSQL result parsers");

		const lossyGlobalParser = createDriverRepository("postgres", field, {
			postgres: {
				types: {
					getTypeParser:
						() =>
						(value: string): string =>
							String(Number(value)),
				},
			},
		});

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(lossyGlobalParser, plan)).toThrow("text result parser is incompatible");

		const exactBinaryOverride = createDriverRepository(
			"postgres",
			field,
			{},
			{
				binary: true,
				types: {
					getTypeParser:
						() =>
						(value: Buffer): string =>
							value.readBigInt64BE().toString(),
				},
			},
		);

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(exactBinaryOverride, plan)).toThrow("PostgreSQL text result parsers");

		const defaultBinaryRepository = createDriverRepository(
			"postgres",
			field,
			{
				postgres: {
					defaults: { binary: true },
					types: {
						getTypeParser:
							() =>
							(value: string): string =>
								value,
					},
				},
			},
			{ binary: false },
		);

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(defaultBinaryRepository, plan)).toThrow("PostgreSQL text result parsers");
	});

	it("validates opaque numeric boundaries against the active storage domain rather than DTO bounds", () => {
		const field: TApiControllerGetListQueryCompiledOrderField = {
			columnMode: "regular",
			columnType: "int",
			hasTransformer: false,
			isColumnArray: false,
			isEnabled: true,
			isNullable: false,
			isSelected: true,
			isUnsigned: false,
			metadata: { description: "rank", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 10, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER },
			path: "rank",
			type: EApiPropertyDescribeType.NUMBER,
		};
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "integer" });
		const validator = ApiControllerGetListCursorDataSourceContract.createValueValidator(repository, createStoragePlan(field));

		expect(() => validator(field, 101)).not.toThrow();
		expect(() => validator(field, 2_147_483_648)).toThrow("active database storage range");
	});

	it("rejects native enums whose schema-dynamic PostgreSQL OID cannot be proven synchronously", () => {
		const field: TApiControllerGetListQueryCompiledOrderField = {
			columnMode: "regular",
			columnType: "enum",
			hasTransformer: false,
			isColumnArray: false,
			isEnabled: true,
			isNullable: false,
			isSelected: true,
			isUnsigned: false,
			metadata: { description: "state", enum: { ACTIVE: "ACTIVE", CLOSED: "CLOSED" }, enumName: "State", type: EApiPropertyDescribeType.ENUM },
			path: "state",
			type: EApiPropertyDescribeType.ENUM,
		};
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "enum" });
		expect(() => ApiControllerGetListCursorDataSourceContract.createValueValidator(repository, createStoragePlan(field))).toThrow("not supported by PostgreSQL CURSOR v1");
	});

	it.each([
		["generic string", { metadata: { description: "name", exampleValue: "cursor", format: EApiPropertyStringType.STRING, maxLength: 100, minLength: 1, pattern: "/.+/", type: EApiPropertyDescribeType.STRING }, type: EApiPropertyDescribeType.STRING }],
		["string enum", { metadata: { description: "state", enum: { ACTIVE: "ACTIVE" }, enumName: "State", type: EApiPropertyDescribeType.ENUM }, type: EApiPropertyDescribeType.ENUM }],
	] as const)("rejects PostgreSQL varchar-backed %s fields outside the v1 matrix", (_label, properties) => {
		const field: TApiControllerGetListQueryCompiledOrderField = {
			columnMode: "regular",
			columnType: "varchar",
			hasTransformer: false,
			isColumnArray: false,
			isEnabled: true,
			isNullable: false,
			isSelected: true,
			isUnsigned: false,
			path: "name",
			...properties,
		};
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "character varying" });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow("not supported by PostgreSQL CURSOR v1");
	});

	it("probes adjacent canonical PostgreSQL UUID values", () => {
		const field: TApiControllerGetListQueryCompiledOrderField = {
			columnMode: "regular",
			columnType: "uuid",
			hasTransformer: false,
			isColumnArray: false,
			isEnabled: true,
			isNullable: false,
			isSelected: true,
			isUnsigned: false,
			metadata: { description: "id", type: EApiPropertyDescribeType.UUID },
			path: "id",
			type: EApiPropertyDescribeType.UUID,
		};
		const repository = createDriverRepository("postgres", field, {
			postgres: {
				types: {
					getTypeParser:
						() =>
						(value: string): string =>
							value.endsWith("2") ? `${value.slice(0, -1)}1` : value,
				},
			},
		});

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow("text result parser is incompatible");
	});

	it.each([
		["boolean", { columnType: "boolean", metadata: { description: "active", type: EApiPropertyDescribeType.BOOLEAN }, path: "active", type: EApiPropertyDescribeType.BOOLEAN }],
		["int4", { columnType: "int", metadata: { description: "rank", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 10, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER }, path: "rank", type: EApiPropertyDescribeType.NUMBER }],
		["uuid", { columnType: "uuid", metadata: { description: "id", type: EApiPropertyDescribeType.UUID }, path: "id", type: EApiPropertyDescribeType.UUID }],
	] as const)("rejects an obviously incompatible process-global PostgreSQL %s parser", (_label, properties) => {
		const field: TApiControllerGetListQueryCompiledOrderField = {
			columnMode: "regular",
			hasTransformer: false,
			isColumnArray: false,
			isEnabled: true,
			isNullable: false,
			isSelected: true,
			isUnsigned: false,
			...properties,
		};
		const repository = createDriverRepository("postgres", field, {
			normalizeType: (): string => (field.columnType === "int" ? "integer" : field.columnType),
			postgres: { types: { getTypeParser: (): ((value: string) => number) => () => 0 } },
		});

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow("text result parser is incompatible");
	});

	it.each(["timestamptz", "timestamp with time zone"])("accepts a %s order field behind the standard PostgreSQL text parser", (columnType) => {
		const field = createTimestampField(columnType);
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).not.toThrow();
	});

	it.each(["timestamp", "timestamp without time zone"])("rejects a %s order field because it has no exact instant", (columnType) => {
		const field = createTimestampField(columnType);
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp without time zone" });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow('CURSOR GET_LIST date order field "createdAt" requires PostgreSQL timestamptz storage because other date column types have no exact instant; the active driver stores it as "timestamp without time zone", so declare the column type "timestamptz"');
	});

	it.each([
		["a create date column without a declared type", "unknown", "timestamp", "timestamp without time zone"],
		["a Date-constructor column", "date-constructor", Date, "timestamp without time zone"],
		["a date column", "date", "date", "date"],
	])("rejects %s at bootstrap with the storage the active driver reports", (_label, compiledType, activeType, normalizedType) => {
		const field = createTimestampField(compiledType);
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => normalizedType });

		(repository.metadata.columns[0] as { type: unknown }).type = activeType;

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow(`date order field "createdAt" requires PostgreSQL timestamptz storage because other date column types have no exact instant; the active driver stores it as "${normalizedType}"`);
	});

	it("accepts a date column without a declared type that the active driver stores as timestamptz", () => {
		const field = createTimestampField("unknown");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });

		(repository.metadata.columns[0] as { type: unknown }).type = "timestamptz";

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).not.toThrow();
	});

	it("keeps rejecting a declared type that differs from the compiled plan", () => {
		const field = createTimestampField("timestamptz");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });

		(repository.metadata.columns[0] as { type: unknown }).type = "timestamp";

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow('active column metadata for "createdAt" differs from the compiled cursor plan');
	});

	it("proves the standard timestamptz parser keeps every millisecond exact", () => {
		const parser = types.getTypeParser(1184, "text") as (value: string) => Date;

		for (let millisecond: number = 0; millisecond < 1000; millisecond += 1) {
			const fraction: string = millisecond.toString().padStart(3, "0").replace(/0+$/u, "");

			expect(parser(`2024-02-29 12:34:56${fraction ? `.${fraction}` : ""}+00`).getMilliseconds()).toBe(millisecond);
		}
	});

	it.each([
		["an inexact result", (value: string): Date => new Date((types.getTypeParser(1184, "text") as (text: string) => Date)(value).getTime() + 1)],
		["a raw string result", (value: string): string => value],
	] as const)("rejects a custom timestamptz text parser with %s", (_label, parser) => {
		const field = createTimestampField("timestamptz");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone", postgres: { types: { getTypeParser: (): typeof parser => parser } } });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow("text result parser is incompatible");
	});

	it.each(["1969-12-31 23:59:59.999+00", "1970-01-01 00:00:00+00", "2024-02-29 12:34:56.789+00", "2024-02-29 15:34:56.7+03", "2024-02-29 07:04:56.12-05:30", "1800-06-01 14:30:17+02:30:17"])("rejects a timestamptz text parser that is inexact only for %s", (probe) => {
		const standardParser = types.getTypeParser(1184, "text") as (value: string) => Date;
		const parser = (value: string): Date => (value === probe ? new Date(standardParser(value).getTime() + 1) : standardParser(value));
		const field = createTimestampField("timestamptz");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone", postgres: { types: { getTypeParser: (): typeof parser => parser } } });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow("text result parser is incompatible");
	});

	it.each([
		["a wider active precision", 6, true],
		["an unset active precision", undefined, true],
		["the compiled precision", 3, false],
	] as const)("compares the compiled temporal precision with %s", (_label, activePrecision, isRejected) => {
		const field = createTimestampField("timestamptz");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });

		Object.assign(repository.metadata.columns[0] as object, { precision: activePrecision });

		const assertion = expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field)));

		if (isRejected) {
			assertion.toThrow('active column metadata for "createdAt" differs from the compiled cursor plan');
		} else {
			assertion.not.toThrow();
		}
	});

	it.each([
		[224, false, 3],
		[225, true, 3],
		[201, false, 6],
		[202, true, 6],
	] as const)("bounds the cursor token of %i timestamptz order fields (rejected: %s) at precision %i by their exact wire length", (fieldCount, isRejected, precision) => {
		const field: TApiControllerGetListQueryCompiledOrderField = { ...createTimestampField("timestamptz"), precision };
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });
		const [column] = repository.metadata.columns;
		const serverFields: Record<string, TApiControllerGetListQueryCompiledOrderField> = { createdAt: field };

		for (let index: number = 1; index < fieldCount; index += 1) {
			const path: string = `occurredAt${index}`;

			serverFields[path] = { ...field, path };
			repository.metadata.columns.push({ ...column, propertyPath: path } as typeof column & object);
		}

		const storagePlan = createStoragePlan(field);
		const plan: TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR> = {
			...storagePlan,
			order: {
				...storagePlan.order,
				defaultOrder: Object.keys(serverFields)
					.filter((path: string): boolean => path !== "createdAt")
					.map((path: string) => ({ direction: EFilterOrderDirection.ASC, field: path })),
				fields: {},
				serverFields,
			},
		};
		const assertion = expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, plan));

		if (isRejected) {
			assertion.toThrow("can exceed the maximum cursor token length");
		} else {
			assertion.not.toThrow();
		}
	});

	it("rejects a temporal order field outside the active timestamp storage contract", () => {
		const field = createTimestampField("date");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "date" });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow('requires PostgreSQL timestamptz storage because other date column types have no exact instant; the active driver stores it as "date"');

		const timeField: TApiControllerGetListQueryCompiledOrderField = { ...createTimestampField("timestamptz"), metadata: { format: EApiPropertyDateType.TIME, identifier: EApiPropertyDateIdentifier.DATE, type: EApiPropertyDescribeType.DATE } };
		const timeRepository = createDriverRepository("postgres", timeField, { normalizeType: (): string => "timestamp with time zone" });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(timeRepository, createStoragePlan(timeField))).toThrow("not supported by PostgreSQL CURSOR v1");
	});

	it("validates temporal cursor boundaries as canonical UTC strings", () => {
		const field = createTimestampField("timestamptz");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });
		const validate = ApiControllerGetListCursorDataSourceContract.createValueValidator(repository, createStoragePlan(field));

		expect(() => validate(field, "2024-02-29T12:34:56.789Z")).not.toThrow();
		expect(() => validate(field, new Date("2024-02-29T12:34:56.789Z"))).toThrow("invalid active storage value");
		expect(() => validate(field, "2024-02-29T12:34:56Z")).toThrow("invalid active storage value");
		expect(() => validate(field, "0000-01-01T00:00:00.000Z")).toThrow("invalid active storage value");
		expect(() => validate(field, Number.POSITIVE_INFINITY)).toThrow("invalid active storage value");
	});

	it.each([undefined, 4, 6] as const)("validates microsecond timestamptz boundaries of precision %s as the database's six-digit UTC text", (precision) => {
		const field: TApiControllerGetListQueryCompiledOrderField = { ...createTimestampField("timestamptz"), precision };
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });
		const validate = ApiControllerGetListCursorDataSourceContract.createValueValidator(repository, createStoragePlan(field));

		expect(() => validate(field, "2026-01-01T12:00:00.123400Z")).not.toThrow();
		expect(() => validate(field, "2026-01-01T12:00:00.123Z")).toThrow("invalid active storage value");
		expect(() => validate(field, "2026-01-01T12:00:00.1234000Z")).toThrow("invalid active storage value");
		expect(() => validate(field, "0000-01-01T00:00:00.000000Z")).toThrow("invalid active storage value");
		expect(() => validate(field, new Date("2026-01-01T12:00:00.123Z"))).toThrow("invalid active storage value");
	});

	describe("physical timestamptz precision", () => {
		const createPhysicalRepository = (precision: number | undefined, query: (sql: string, parameters: Array<unknown>) => Promise<unknown>, isInitialized: boolean = true): Repository<CursorQueryEntity> => {
			const field: TApiControllerGetListQueryCompiledOrderField = { ...createTimestampField("timestamptz"), precision };
			const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });

			Object.assign(repository.manager.dataSource, { isInitialized, query });
			Object.assign(repository.metadata, { name: "LedgerEntity", schema: undefined, tableName: "ledger" });
			Object.assign(repository.metadata.columns[0] as object, { databaseName: "created_at" });

			return repository;
		};
		const createPhysicalPlan = (precision: number | undefined): TApiControllerGetListQueryCompiledPlan => createStoragePlan({ ...createTimestampField("timestamptz"), precision });

		it("refuses a millisecond field whose physical column holds microseconds, naming the entity, both precisions and the fix", async () => {
			const query = vi.fn(async () => [{ precision: 6 }]);
			const repository = createPhysicalRepository(3, query);

			await expect(ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(repository, createPhysicalPlan(3))).rejects.toThrow('CURSOR GET_LIST date order field "createdAt" of entity "LedgerEntity" declares timestamptz precision 3, but its physical column "created_at" has precision 6, so paging by milliseconds would skip or repeat rows tied within one millisecond; remove the declared precision or declare precision 6');
			expect(query).toHaveBeenCalledWith(expect.stringContaining("information_schema.columns"), [null, "ledger", "created_at"]);
		});

		it.each([0, 3])("accepts a millisecond field whose physical column has precision %s and reads it once per DataSource", async (physical) => {
			const query = vi.fn(async () => [{ precision: physical }]);
			const repository = createPhysicalRepository(3, query);

			await ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(repository, createPhysicalPlan(3));
			await ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(repository, createPhysicalPlan(3));

			expect(query).toHaveBeenCalledTimes(1);
		});

		it.each([undefined, 4, 6] as const)("reads nothing for a microsecond field of precision %s, which pages by the database's text", async (precision) => {
			const query = vi.fn(async () => [{ precision: 6 }]);

			await ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(createPhysicalRepository(precision, query), createPhysicalPlan(precision));

			expect(query).not.toHaveBeenCalled();
		});

		it("leaves a DataSource that has not started to the check before query I/O", async () => {
			const query = vi.fn(async () => [{ precision: 6 }]);

			await ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(createPhysicalRepository(3, query, false), createPhysicalPlan(3));

			expect(query).not.toHaveBeenCalled();
		});

		it("leaves a column the table does not have yet to the next check, which reads it again", async () => {
			const query = vi
				.fn()
				.mockResolvedValueOnce([])
				.mockResolvedValue([{ precision: 6 }]);
			const repository = createPhysicalRepository(3, query);

			await ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(repository, createPhysicalPlan(3));
			await expect(ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(repository, createPhysicalPlan(3))).rejects.toThrow("has precision 6");

			expect(query).toHaveBeenCalledTimes(2);
		});

		it("reads the column again after a failed read", async () => {
			const query = vi
				.fn()
				.mockRejectedValueOnce(new Error("connection lost"))
				.mockResolvedValue([{ precision: 3 }]);
			const repository = createPhysicalRepository(3, query);

			await expect(ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(repository, createPhysicalPlan(3))).rejects.toThrow("connection lost");
			await ApiControllerGetListCursorDataSourceContract.assertPhysicalPrecisionSafe(repository, createPhysicalPlan(3));

			expect(query).toHaveBeenCalledTimes(2);
		});

		it("names the route when the route check refuses", async () => {
			const repository = createPhysicalRepository(3, async () => [{ precision: 6 }]);

			await expect(ApiControllerGetListCursorDataSourceContract.assertRoutePhysicalPrecisionSafe(repository, createPhysicalPlan(3), 'Controller "LedgerController" route "getList"')).rejects.toThrow('Controller "LedgerController" route "getList": CURSOR GET_LIST date order field "createdAt"');
		});
	});

	it("keeps millisecond timestamptz boundaries of precision 3 as three-digit UTC text", () => {
		const field = createTimestampField("timestamptz");
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => "timestamp with time zone" });
		const validate = ApiControllerGetListCursorDataSourceContract.createValueValidator(repository, createStoragePlan(field));

		expect(() => validate(field, "2026-01-01T12:00:00.123400Z")).toThrow("invalid active storage value");
	});

	it.each([
		[undefined, "timestamp"],
		[6, "timestamp without time zone"],
	] as const)("rejects a microsecond date order field of precision %s stored as %s because the session zone would read it", (precision, storageType) => {
		const field: TApiControllerGetListQueryCompiledOrderField = { ...createTimestampField(storageType), precision };
		const repository = createDriverRepository("postgres", field, { normalizeType: (): string => storageType });

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow("requires PostgreSQL timestamptz storage");
	});

	it.each([
		["createdAt then id", ["createdAt", "id"], false],
		["id then createdAt", ["id", "createdAt"], false],
		["a non-key tie-breaker first", ["group", "id", "createdAt"], false],
		["a missing component", ["id"], true],
		["a component before a non-key tie-breaker", ["createdAt", "group", "id"], true],
	] as const)("requires the complete active primary key as the final tie-breakers: %s", (_label, tieBreakerFields, isRejected) => {
		const createdAtField = createTimestampField("timestamptz");
		const uuidField: TApiControllerGetListQueryCompiledOrderField = { ...createdAtField, columnType: "uuid", metadata: { description: "id", type: EApiPropertyDescribeType.UUID }, path: "id", precision: undefined, type: EApiPropertyDescribeType.UUID };
		const integerField: TApiControllerGetListQueryCompiledOrderField = { ...createdAtField, columnType: "int", metadata: { description: "group", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 10, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER }, path: "group", precision: undefined, type: EApiPropertyDescribeType.NUMBER };
		const repository = createDriverRepository("postgres", createdAtField, { normalizeType: (column: { type?: unknown }): string => ({ int: "integer", timestamptz: "timestamp with time zone", uuid: "uuid" })[String(column.type)] ?? "" });
		const [createdAtColumn] = repository.metadata.columns;
		const idColumn = { ...createdAtColumn, precision: undefined, propertyPath: "id", type: "uuid" };
		const groupColumn = { ...createdAtColumn, precision: undefined, propertyPath: "group", type: "int" };

		repository.metadata.columns.push(idColumn as typeof createdAtColumn & object, groupColumn as typeof createdAtColumn & object);
		repository.metadata.primaryColumns.push(idColumn as typeof createdAtColumn & object);

		const plan: TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR> = {
			...createStoragePlan(createdAtField),
			order: {
				defaultOrder: [],
				fields: {},
				isLegacy: false,
				serverFields: { createdAt: createdAtField, group: integerField, id: uuidField },
				tieBreakers: tieBreakerFields.map((field: string) => ({ direction: EFilterOrderDirection.ASC, field })),
			},
		};
		const assertion = expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, plan));

		if (isRejected) {
			assertion.toThrow("complete primary key");
		} else {
			assertion.not.toThrow();
		}
	});

	it("checks token capacity per effective order alternative rather than summing mutually exclusive fields", () => {
		const identifierField: TApiControllerGetListQueryCompiledOrderField = {
			columnMode: "regular",
			columnType: "uuid",
			hasTransformer: false,
			isColumnArray: false,
			isEnabled: false,
			isNullable: false,
			isSelected: true,
			isUnsigned: false,
			metadata: { description: "id", type: EApiPropertyDescribeType.UUID },
			path: "id",
			type: EApiPropertyDescribeType.UUID,
		};
		const repository = createDriverRepository("postgres", identifierField);
		const serverFields: Record<string, TApiControllerGetListQueryCompiledOrderField> = { id: identifierField };
		const enabledFields: Record<string, TApiControllerGetListQueryCompiledOrderField> = {};
		const activeColumns: Array<Record<string, unknown>> = [];

		for (let index: number = 0; index < 256; index += 1) {
			const fieldName: string = `alternative${index}`;
			const field: TApiControllerGetListQueryCompiledOrderField = {
				columnMode: "regular",
				columnType: "uuid",
				hasTransformer: false,
				isColumnArray: false,
				isEnabled: true,
				isNullable: false,
				isSelected: true,
				isUnsigned: false,
				metadata: { description: fieldName, type: EApiPropertyDescribeType.UUID },
				path: fieldName,
				type: EApiPropertyDescribeType.UUID,
			};

			serverFields[fieldName] = field;
			enabledFields[fieldName] = field;
			activeColumns.push({ isArray: false, isNullable: false, isSelect: true, isVirtual: false, isVirtualProperty: false, length: "", precision: undefined, propertyPath: fieldName, scale: undefined, transformer: undefined, type: "uuid", unsigned: false });
		}

		repository.metadata.columns.push(...(activeColumns as unknown as typeof repository.metadata.columns));
		const plan: TApiControllerGetListQueryCompiledPlan<EApiControllerGetListQueryPaginationMode.CURSOR> = {
			controllerName: "AlternativeStorageCursorController",
			filter: { fields: {}, isLegacy: false },
			order: {
				defaultOrder: [{ direction: EFilterOrderDirection.ASC, field: "alternative0" }],
				fields: enabledFields,
				isLegacy: false,
				serverFields,
				tieBreakers: [{ direction: EFilterOrderDirection.ASC, field: "id" }],
			},
			pagination: { mode: EApiControllerGetListQueryPaginationMode.CURSOR },
			schemaName: "AlternativeStorageCursorQueryDTO",
			signature: "alternative-storage-cursor-signature",
		};

		expect(() => ApiControllerGetListCursorDataSourceContract.createValueValidator(repository, plan)).not.toThrow();
	});

	it.each([
		[
			"BOOLEAN",
			{
				columnMode: "regular",
				columnType: "boolean",
				hasTransformer: false,
				isColumnArray: false,
				isEnabled: true,
				isNullable: false,
				isSelected: true,
				isUnsigned: false,
				metadata: { description: "active", type: EApiPropertyDescribeType.BOOLEAN },
				path: "active",
				type: EApiPropertyDescribeType.BOOLEAN,
			},
		],
		[
			"Number constructor",
			{
				columnMode: "regular",
				columnType: "number-constructor",
				hasTransformer: false,
				isColumnArray: false,
				isEnabled: true,
				isNullable: false,
				isSelected: true,
				isUnsigned: false,
				metadata: { description: "rank", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 10, minimum: 0, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER },
				path: "rank",
				type: EApiPropertyDescribeType.NUMBER,
			},
		],
		[
			"FLOAT",
			{
				columnMode: "regular",
				columnType: "double",
				hasTransformer: false,
				isColumnArray: false,
				isEnabled: true,
				isNullable: false,
				isSelected: true,
				isUnsigned: false,
				metadata: { description: "score", exampleValue: 0.1, format: EApiPropertyNumberType.DOUBLE, maximum: 10, minimum: 0, multipleOf: 0.1, type: EApiPropertyDescribeType.NUMBER },
				path: "score",
				type: EApiPropertyDescribeType.NUMBER,
			},
		],
		[
			"DATETIME",
			{
				columnMode: "regular",
				columnType: "datetime",
				hasTransformer: false,
				isColumnArray: false,
				isEnabled: true,
				isNullable: false,
				isSelected: true,
				isUnsigned: false,
				metadata: { format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.DATE, type: EApiPropertyDescribeType.DATE },
				path: "releasedAt",
				precision: 3,
				type: EApiPropertyDescribeType.DATE,
			},
		],
	] as const)("rejects %s storage when the active SQLite driver cannot prove exact keyset values", (_label, field) => {
		const repository = createDriverRepository("better-sqlite3", field, dataSource.driver);

		expect(() => ApiControllerGetListCursorDataSourceContract.assertSafe(repository, createStoragePlan(field))).toThrow("CURSOR GET_LIST");
	});
});
