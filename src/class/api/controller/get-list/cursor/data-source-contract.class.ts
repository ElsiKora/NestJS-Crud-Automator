import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerGetListQueryPlanOrderEntry } from "@interface/class/api/controller/get-list/query";
import type { TApiControllerGetListQueryCompiledOrderField } from "@type/class/api/controller/get-list/compiled/order-field.type";
import type { TApiControllerGetListQueryCompiledPlan } from "@type/class/api/controller/get-list/compiled/plan.type";
import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { DataSource, EntityMetadata, EntitySubscriberInterface, EntityTarget, Repository } from "typeorm";

import { API_CONTROLLER_CURSOR_EXACT_TIMESTAMP_PATTERN, API_CONTROLLER_CURSOR_MILLISECOND_TIMESTAMP_MAXIMUM_PRECISION, API_CONTROLLER_CURSOR_TIMESTAMP_MAXIMUM_PRECISION, API_CONTROLLER_CURSOR_TIMESTAMP_PATTERN, API_CONTROLLER_CURSOR_TOKEN_MAX_LENGTH } from "@constant/api-controller-cursor.constant";
import { API_CONTROLLER_TESTING_GUIDE_URL } from "@constant/api-controller-testing-guide.constant";
import { DATABASE_COLUMN_TYPE_CONSTANT } from "@constant/database-column-type.constant";
import { EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType } from "@enum/decorator/api";
import { ApiControllerGetListQueryIsExactCursorInstant } from "@utility/api/controller/get-list/query/is-exact-cursor-instant.utility";
import { ApiControllerGetListQueryResolveCursorOrderFields } from "@utility/api/controller/get-list/query/resolve-cursor-order-fields.utility";
import { EnumValues } from "@utility/enum/values.utility";
import { ErrorException } from "@utility/error/exception.utility";
import { ObjectFindPropertyDescriptor } from "@utility/object-find-property-descriptor.utility";

const ERROR_EXCEPTION_PREFIX_PATTERN: RegExp = /^\[NestJS-Crud-Automator\] /u;

// The physical timestamptz precision of each column, read once per DataSource.
const PHYSICAL_TIMESTAMP_PRECISIONS: WeakMap<DataSource, Map<string, Promise<null | number>>> = new WeakMap<DataSource, Map<string, Promise<null | number>>>();
const POSTGRES_BOOLEAN_OID: number = 16;
const POSTGRES_BIGINT_OID: number = 20;
const POSTGRES_SMALLINT_OID: number = 21;
const POSTGRES_INTEGER_OID: number = 23;
const POSTGRES_TIMESTAMPTZ_OID: number = 1184;
const POSTGRES_UUID_OID: number = 2950;
const POSTGRES_BIGINT_PROBE: string = "9007199254740992";
const SIGNED_BIGINT_MAXIMUM: bigint = 9_223_372_036_854_775_807n;
const SIGNED_BIGINT_MINIMUM: bigint = -9_223_372_036_854_775_808n;
const BASE64_INPUT_GROUP_SIZE: number = 3;
const BASE64_OUTPUT_GROUP_SIZE: number = 4;
const BOOLEAN_JSON_MAXIMUM_BYTES: number = 5;
const JSON_STRING_QUOTES_BYTES: number = 2;
const NUMBER_JSON_MAXIMUM_BYTES: number = 25;
const SIGNED_BIGINT_JSON_MAXIMUM_BYTES: number = 22;
const CURSOR_CONTEXT_HASH_LENGTH: number = 64;
const BINARY_RADIX: number = 2;
const SIGNED_WIDTH_OFFSET: number = 1;
const TIMESTAMP_TEXT_LENGTH: number = 24;
const EXACT_TIMESTAMP_TEXT_LENGTH: number = 27;
const UUID_TEXT_LENGTH: number = 36;
const UUID_VALUE_PATTERN: RegExp = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/u;
const INTEGER_BITS_16: number = 16;
const INTEGER_BITS_32: number = 32;
const SIGNED_SMALLINT_MINIMUM: number = -32_768;
const SIGNED_SMALLINT_MAXIMUM: number = 32_767;
const SIGNED_INTEGER_MINIMUM: number = -2_147_483_648;
const SIGNED_INTEGER_MAXIMUM: number = 2_147_483_647;

const INTEGER_STORAGE_BITS: Readonly<Record<string, number>> = Object.freeze({
	"postgres:integer": INTEGER_BITS_32,
	"postgres:smallint": INTEGER_BITS_16,
});

const EXACT_STORAGE_TYPES_BY_DRIVER: Readonly<Record<string, Readonly<Record<string, ReadonlySet<string>>>>> = Object.freeze({
	postgres: Object.freeze({
		BIGINT_STRING: new Set<string>(["bigint"]),
		BOOLEAN: new Set<string>(["boolean"]),
		ENUM_NUMBER: new Set<string>(["integer", "smallint"]),
		INTEGER: new Set<string>(["integer", "smallint"]),
		TIMESTAMPTZ: DATABASE_COLUMN_TYPE_CONSTANT.INSTANT,
		UUID: new Set<string>(["uuid"]),
	}),
});

/**
 * Proves that the active repository uses an exact database/storage/hydration
 * contract for every protected cursor tuple field.
 */
export class ApiControllerGetListCursorDataSourceContract {
	/**
	 * Refuses a millisecond timestamptz order field whose physical column holds finer values, which the millisecond path would round.
	 * A field that declares precision 0 to 3 pages by a JS Date, so a physical precision above 3 would skip or repeat rows tied within one millisecond.
	 * The physical precision of each column is read once per DataSource; a column the table does not have yet is read again by the next check. A DataSource that has not started, or that is not PostgreSQL, is not checked.
	 * @param {Repository<E>} repository - Repository of the route entity
	 * @param {TApiControllerGetListQueryCompiledPlan} plan - Compiled query plan of the route
	 * @template E - The entity type
	 * @returns {Promise<void>} Resolves when every millisecond field is millisecond storage
	 * @throws {Error} When a millisecond field is stored finer, or its column cannot be read
	 */
	public static async assertPhysicalPrecisionSafe<E extends IApiBaseEntity>(repository: Repository<E>, plan: TApiControllerGetListQueryCompiledPlan): Promise<void> {
		const dataSource: DataSource = repository.manager.dataSource;

		if (!dataSource.isInitialized || this.getDriverType(repository) !== "postgres") {
			return;
		}

		for (const field of this.getOrderFields(plan)) {
			if (this.getStorageContract(field) !== "TIMESTAMPTZ" || ApiControllerGetListQueryIsExactCursorInstant(field)) {
				continue;
			}

			const column: TTypeOrmColumnMetadata | undefined = repository.metadata.columns.find((candidate: TTypeOrmColumnMetadata): boolean => candidate.propertyPath === field.path);

			if (!column) {
				throw ErrorException(`CURSOR GET_LIST active repository is missing order field "${field.path}"`);
			}

			const physicalPrecision: null | number = await this.readPhysicalPrecision(dataSource, repository.metadata, column);

			// A table created after the DataSource started has no column yet; the route reads it again before query I/O.
			if (physicalPrecision !== null && physicalPrecision > API_CONTROLLER_CURSOR_MILLISECOND_TIMESTAMP_MAXIMUM_PRECISION) {
				throw ErrorException(`CURSOR GET_LIST date order field "${field.path}" of entity "${repository.metadata.name}" declares timestamptz precision ${String(field.precision)}, but its physical column "${column.databaseName}" has precision ${String(physicalPrecision)}, so paging by milliseconds would skip or repeat rows tied within one millisecond; remove the declared precision or declare precision ${String(API_CONTROLLER_CURSOR_TIMESTAMP_MAXIMUM_PRECISION)}`);
			}
		}
	}

	/**
	 * Runs the physical precision check for a route, naming the route and the testing guide when it fails.
	 * @param {Repository<E>} repository - Repository of the route entity
	 * @param {TApiControllerGetListQueryCompiledPlan} plan - Compiled query plan of the route
	 * @param {string} source - Route named in the error
	 * @template E - The entity type
	 * @returns {Promise<void>} Resolves when every millisecond field is millisecond storage
	 * @throws {Error} When a millisecond field is stored finer, or its column cannot be read
	 */
	public static async assertRoutePhysicalPrecisionSafe<E extends IApiBaseEntity>(repository: Repository<E>, plan: TApiControllerGetListQueryCompiledPlan, source: string): Promise<void> {
		try {
			await this.assertPhysicalPrecisionSafe(repository, plan);
		} catch (error) {
			throw this.createRouteError(error, source);
		}
	}

	/**
	 * Runs the contract for a route at application bootstrap, naming the route and the testing guide when it fails.
	 * @param {Repository<E>} repository - Repository of the route entity
	 * @param {TApiControllerGetListQueryCompiledPlan} plan - Compiled query plan of the route
	 * @param {string} source - Route named in the error
	 * @template E - The entity type
	 * @throws {Error} When the active database or storage cannot serve the route
	 */
	public static assertRouteSafe<E extends IApiBaseEntity>(repository: Repository<E>, plan: TApiControllerGetListQueryCompiledPlan, source: string): void {
		try {
			this.assertSafe(repository, plan);
		} catch (error) {
			throw this.createRouteError(error, source);
		}
	}

	public static assertSafe<E extends IApiBaseEntity>(repository: Repository<E>, plan?: TApiControllerGetListQueryCompiledPlan): void {
		if (plan) {
			this.assertStorageSafe(repository, plan);
		}

		const target: EntityTarget<E> = repository.metadata.target;

		if (repository.metadata.afterLoadListeners.length > 0) {
			throw ErrorException("CURSOR GET_LIST entity cannot use a TypeORM afterLoad listener");
		}

		for (const subscriber of repository.manager.dataSource.subscribers) {
			if (this.hasAfterLoad(subscriber) && this.isApplicable(subscriber, target)) {
				throw ErrorException("CURSOR GET_LIST entity cannot use an applicable TypeORM afterLoad subscriber");
			}
		}
	}

	/**
	 * Creates the value validator for a request, naming the route and the testing guide when the contract fails.
	 * A request-scoped controller has no bootstrap check, so this is where such a route learns its database cannot serve it.
	 * @param {Repository<E>} repository - Active repository of the request
	 * @param {TApiControllerGetListQueryCompiledPlan} plan - Compiled query plan of the route
	 * @param {string} source - Route named in the error
	 * @template E - The entity type
	 * @returns {(field: TApiControllerGetListQueryCompiledOrderField, value: unknown) => void} The value validator
	 * @throws {Error} When the active database or storage cannot serve the route
	 */
	public static createRouteValueValidator<E extends IApiBaseEntity>(repository: Repository<E>, plan: TApiControllerGetListQueryCompiledPlan, source: string): (field: TApiControllerGetListQueryCompiledOrderField, value: unknown) => void {
		try {
			return this.createValueValidator(repository, plan);
		} catch (error) {
			throw this.createRouteError(error, source);
		}
	}

	public static createValueValidator<E extends IApiBaseEntity>(repository: Repository<E>, plan: TApiControllerGetListQueryCompiledPlan): (field: TApiControllerGetListQueryCompiledOrderField, value: unknown) => void {
		this.assertSafe(repository, plan);
		const driverType: string | undefined = this.getDriverType(repository);

		if (!driverType) {
			throw ErrorException("CURSOR GET_LIST requires a supported exact active database storage contract");
		}

		const contracts: ReadonlyArray<Readonly<{ field: TApiControllerGetListQueryCompiledOrderField; normalizedStorageType: string; storageContract: string }>> = Object.freeze(
			this.getOrderFields(plan).map((field: TApiControllerGetListQueryCompiledOrderField): Readonly<{ field: TApiControllerGetListQueryCompiledOrderField; normalizedStorageType: string; storageContract: string }> => {
				const column: TTypeOrmColumnMetadata | undefined = repository.metadata.columns.find((candidate: TTypeOrmColumnMetadata): boolean => candidate.propertyPath === field.path);

				if (!column) {
					throw ErrorException(`CURSOR GET_LIST active repository is missing order field "${field.path}"`);
				}

				return Object.freeze({
					field,
					normalizedStorageType: this.normalizeActiveStorageType(repository, column),
					storageContract: this.getStorageContract(field),
				});
			}),
		);

		return Object.freeze((field: TApiControllerGetListQueryCompiledOrderField, value: unknown): void => {
			const contract: Readonly<{ field: TApiControllerGetListQueryCompiledOrderField; normalizedStorageType: string; storageContract: string }> | undefined = contracts.find((candidate: Readonly<{ field: TApiControllerGetListQueryCompiledOrderField; normalizedStorageType: string; storageContract: string }>): boolean => candidate.field === field && candidate.field.path === field.path);

			if (!contract) {
				throw ErrorException("CURSOR GET_LIST storage validator received an unknown order field");
			}

			this.assertStorageValueSafe(driverType, contract.normalizedStorageType, contract.storageContract, contract.field, value);
		});
	}

	private static assertActiveColumnMatches(field: TApiControllerGetListQueryCompiledOrderField, column: TTypeOrmColumnMetadata): void {
		const columnType: string = this.normalizeDeclaredColumnType(column.type);
		const columnPrecision: null | number | undefined = column.precision ?? undefined;
		const fieldPrecision: null | number | undefined = field.precision ?? undefined;

		// A date field compiled without a declared type, the only kind the plan admits, takes the type TypeORM derives at bootstrap.
		if (column.propertyPath !== field.path || (field.columnType !== "unknown" && columnType !== field.columnType) || columnPrecision !== fieldPrecision || column.scale !== field.scale || column.isArray !== field.isColumnArray || column.isNullable !== field.isNullable || column.isSelect !== field.isSelected || column.unsigned !== field.isUnsigned || Boolean(column.transformer) !== field.hasTransformer) {
			throw ErrorException(`CURSOR GET_LIST active column metadata for "${field.path}" differs from the compiled cursor plan`);
		}

		if (column.isArray || column.isNullable || !column.isSelect || column.transformer || column.isVirtual || column.isVirtualProperty) {
			throw ErrorException(`CURSOR GET_LIST active order field "${field.path}" is not an exact selected persisted scalar`);
		}
	}

	private static assertExactPostgresTextParser<E extends IApiBaseEntity>(repository: Repository<E>, storageContract: string, normalizedStorageType: string): void {
		const dataSource: Repository<E>["manager"]["dataSource"] = repository.manager.dataSource;
		const driver: unknown = dataSource.driver;
		const postgres: unknown = driver && typeof driver === "object" && "postgres" in driver ? driver.postgres : undefined;
		const driverTypes: unknown = postgres && typeof postgres === "object" && "types" in postgres ? postgres.types : undefined;
		const getTypeParser: unknown = driverTypes && typeof driverTypes === "object" && "getTypeParser" in driverTypes ? driverTypes.getTypeParser : undefined;

		if (typeof getTypeParser !== "function") {
			throw ErrorException("CURSOR GET_LIST active PostgreSQL driver cannot prove its text result parsers");
		}

		let oid: number;
		let probes: ReadonlyArray<Readonly<[string, unknown]>>;

		if (storageContract === "BOOLEAN" && normalizedStorageType === "boolean") {
			oid = POSTGRES_BOOLEAN_OID;
			probes = Object.freeze([this.createPostgresParserProbe("t", true), this.createPostgresParserProbe("f", false)]);
		} else if ((storageContract === "INTEGER" || storageContract === "ENUM_NUMBER") && normalizedStorageType === "smallint") {
			oid = POSTGRES_SMALLINT_OID;
			probes = Object.freeze([this.createPostgresParserProbe(SIGNED_SMALLINT_MINIMUM.toString(), SIGNED_SMALLINT_MINIMUM), this.createPostgresParserProbe("-1", -1), this.createPostgresParserProbe("0", 0), this.createPostgresParserProbe("1", 1), this.createPostgresParserProbe(SIGNED_SMALLINT_MAXIMUM.toString(), SIGNED_SMALLINT_MAXIMUM)]);
		} else if ((storageContract === "INTEGER" || storageContract === "ENUM_NUMBER") && normalizedStorageType === "integer") {
			oid = POSTGRES_INTEGER_OID;
			probes = Object.freeze([this.createPostgresParserProbe(SIGNED_INTEGER_MINIMUM.toString(), SIGNED_INTEGER_MINIMUM), this.createPostgresParserProbe("-1", -1), this.createPostgresParserProbe("0", 0), this.createPostgresParserProbe("1", 1), this.createPostgresParserProbe(SIGNED_INTEGER_MAXIMUM.toString(), SIGNED_INTEGER_MAXIMUM)]);
		} else if (storageContract === "BIGINT_STRING" && normalizedStorageType === "bigint") {
			oid = POSTGRES_BIGINT_OID;
			probes = Object.freeze([SIGNED_BIGINT_MINIMUM.toString(), "-9007199254740993", "-9007199254740992", POSTGRES_BIGINT_PROBE, "9007199254740993", SIGNED_BIGINT_MAXIMUM.toString()].map((probe: string): Readonly<[string, unknown]> => this.createPostgresParserProbe(probe, probe)));
		} else if (storageContract === "UUID" && normalizedStorageType === "uuid") {
			oid = POSTGRES_UUID_OID;
			probes = Object.freeze(["00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-000000000002", "ffffffff-ffff-ffff-ffff-ffffffffffff"].map((probe: string): Readonly<[string, unknown]> => this.createPostgresParserProbe(probe, probe)));
		} else if (storageContract === "TIMESTAMPTZ" && DATABASE_COLUMN_TYPE_CONSTANT.INSTANT.has(normalizedStorageType)) {
			oid = POSTGRES_TIMESTAMPTZ_OID;
			probes = Object.freeze([
				this.createPostgresParserProbe("1969-12-31 23:59:59.999+00", new Date("1969-12-31T23:59:59.999Z")),
				this.createPostgresParserProbe("1970-01-01 00:00:00+00", new Date("1970-01-01T00:00:00.000Z")),
				this.createPostgresParserProbe("2024-02-29 12:34:56.789+00", new Date("2024-02-29T12:34:56.789Z")),
				this.createPostgresParserProbe("2024-02-29 15:34:56.7+03", new Date("2024-02-29T12:34:56.700Z")),
				this.createPostgresParserProbe("2024-02-29 07:04:56.12-05:30", new Date("2024-02-29T12:34:56.120Z")),
				this.createPostgresParserProbe("1800-06-01 14:30:17+02:30:17", new Date("1800-06-01T12:00:00.000Z")),
			]);
		} else {
			throw ErrorException("CURSOR GET_LIST active PostgreSQL storage has no proven text result parser");
		}

		try {
			const parser: unknown = Reflect.apply(getTypeParser, driverTypes, [oid, "text"]);

			if (typeof parser !== "function" || !probes.every(([input, expected]: Readonly<[string, unknown]>): boolean => this.isPostgresParserResultExact(Reflect.apply(parser, undefined, [input]), expected))) {
				throw ErrorException("CURSOR GET_LIST active PostgreSQL text result parser is incompatible with an order field");
			}
		} catch {
			throw ErrorException("CURSOR GET_LIST active PostgreSQL text result parser is incompatible with an order field");
		}
	}

	private static assertIntegerStorageValue(driverType: string, normalizedStorageType: string, field: TApiControllerGetListQueryCompiledOrderField, value: unknown): void {
		const storageKey: string = `${driverType}:${normalizedStorageType}`;
		const bits: number | undefined = INTEGER_STORAGE_BITS[storageKey];

		if (!bits || typeof value !== "number" || !Number.isSafeInteger(value)) {
			throw ErrorException(`CURSOR GET_LIST integer order field "${field.path}" has an invalid active storage value`);
		}

		const databaseMinimum: number = -(BINARY_RADIX ** (bits - SIGNED_WIDTH_OFFSET));
		const databaseMaximum: number = BINARY_RADIX ** (bits - SIGNED_WIDTH_OFFSET) - SIGNED_WIDTH_OFFSET;

		if (value < databaseMinimum || value > databaseMaximum) {
			throw ErrorException(`CURSOR GET_LIST integer order field "${field.path}" exceeds its active database storage range`);
		}
	}

	private static assertPrimaryTieBreakers<E extends IApiBaseEntity>(repository: Repository<E>, plan: TApiControllerGetListQueryCompiledPlan): void {
		const primaryFields: ReadonlySet<string> = new Set<string>(repository.metadata.primaryColumns.map((column: TTypeOrmColumnMetadata): string => column.propertyPath));
		const finalTieBreakers: ReadonlyArray<IApiControllerGetListQueryPlanOrderEntry> = (plan.order.tieBreakers ?? []).slice(-primaryFields.size);

		if (primaryFields.size === 0 || finalTieBreakers.length !== primaryFields.size || finalTieBreakers.some((entry: IApiControllerGetListQueryPlanOrderEntry): boolean => !primaryFields.has(entry.field))) {
			throw ErrorException("CURSOR GET_LIST active repository must use the final order fields as its complete primary key");
		}
	}

	private static assertStorageSafe<E extends IApiBaseEntity>(repository: Repository<E>, plan: TApiControllerGetListQueryCompiledPlan): void {
		const driverType: string | undefined = this.getDriverType(repository);
		const fields: ReadonlyArray<TApiControllerGetListQueryCompiledOrderField> = this.getOrderFields(plan);
		const driverStorage: Readonly<Record<string, ReadonlySet<string>>> | undefined = driverType ? EXACT_STORAGE_TYPES_BY_DRIVER[driverType] : undefined;

		if (!driverType || !driverStorage) {
			throw ErrorException(`CURSOR GET_LIST supports only PostgreSQL; the active driver is "${driverType ?? "unknown"}"`);
		}

		if (driverType === "postgres" && this.isPostgresBinaryMode(repository)) {
			throw ErrorException("CURSOR GET_LIST requires PostgreSQL text result parsers for exact cursor values");
		}

		if (driverType === "postgres" && this.hasCustomPostgresTypes(repository)) {
			throw ErrorException("CURSOR GET_LIST cannot prove custom PostgreSQL result parsers");
		}

		this.assertPrimaryTieBreakers(repository, plan);
		const checkedParserContracts: Set<string> = new Set<string>();

		for (const field of fields) {
			const column: TTypeOrmColumnMetadata | undefined = repository.metadata.columns.find((candidate: TTypeOrmColumnMetadata): boolean => candidate.propertyPath === field.path);

			if (!column) {
				throw ErrorException(`CURSOR GET_LIST active repository is missing order field "${field.path}"`);
			}

			this.assertActiveColumnMatches(field, column);

			const storageContract: string = this.getStorageContract(field);
			const normalizedStorageType: string = this.normalizeActiveStorageType(repository, column);

			if (storageContract === "TIMESTAMPTZ" && !driverStorage[storageContract]?.has(normalizedStorageType)) {
				throw ErrorException(`CURSOR GET_LIST date order field "${field.path}" requires PostgreSQL timestamptz storage because other date column types have no exact instant; the active driver stores it as "${normalizedStorageType}", so declare the column type "timestamptz"`);
			}

			if (!driverStorage[storageContract]?.has(normalizedStorageType)) {
				throw ErrorException(`CURSOR GET_LIST order field "${field.path}" has no proven exact active database representation`);
			}

			if (field.isUnsigned) {
				throw ErrorException(`CURSOR GET_LIST order field "${field.path}" cannot use unsigned metadata with active PostgreSQL storage`);
			}

			const parserContract: string = `${storageContract}:${normalizedStorageType}`;

			if (!checkedParserContracts.has(parserContract)) {
				this.assertExactPostgresTextParser(repository, storageContract, normalizedStorageType);
				checkedParserContracts.add(parserContract);
			}
		}

		this.assertTokenCapacitySafe(plan);
	}

	private static assertStorageValueSafe(driverType: string, normalizedStorageType: string, storageContract: string, field: TApiControllerGetListQueryCompiledOrderField, value: unknown): void {
		if (storageContract === "BOOLEAN") {
			if (typeof value !== "boolean") {
				throw ErrorException(`CURSOR GET_LIST boolean order field "${field.path}" has an invalid active storage value`);
			}

			return;
		}

		if (storageContract === "INTEGER" || storageContract === "ENUM_NUMBER") {
			this.assertIntegerStorageValue(driverType, normalizedStorageType, field, value);

			return;
		}

		if (storageContract === "BIGINT_STRING") {
			if (typeof value !== "string" || !/^(?:0|-?[1-9]\d*)$/u.test(value)) {
				throw ErrorException(`CURSOR GET_LIST bigint-string order field "${field.path}" has an invalid active storage value`);
			}

			const bigintValue: bigint = BigInt(value);

			if (bigintValue < SIGNED_BIGINT_MINIMUM || bigintValue > SIGNED_BIGINT_MAXIMUM) {
				throw ErrorException(`CURSOR GET_LIST bigint-string order field "${field.path}" exceeds the active PostgreSQL bigint domain`);
			}

			return;
		}

		if (storageContract === "UUID") {
			if (typeof value !== "string" || !UUID_VALUE_PATTERN.test(value)) {
				throw ErrorException(`CURSOR GET_LIST UUID order field "${field.path}" has an invalid active storage value`);
			}

			return;
		}

		if (storageContract === "TIMESTAMPTZ") {
			const pattern: RegExp = ApiControllerGetListQueryIsExactCursorInstant(field) ? API_CONTROLLER_CURSOR_EXACT_TIMESTAMP_PATTERN : API_CONTROLLER_CURSOR_TIMESTAMP_PATTERN;

			if (typeof value !== "string" || !pattern.test(value)) {
				throw ErrorException(`CURSOR GET_LIST timestamptz order field "${field.path}" has an invalid active storage value`);
			}

			return;
		}

		throw ErrorException(`CURSOR GET_LIST order field "${field.path}" has no active storage value contract`);
	}

	private static assertTokenCapacitySafe(plan: TApiControllerGetListQueryCompiledPlan): void {
		const emptyPayloadBytes: number = Buffer.byteLength(JSON.stringify({ c: "0".repeat(CURSOR_CONTEXT_HASH_LENGTH), v: 1, values: [] }), "utf8");

		for (const fields of this.getOrderFieldSequences(plan)) {
			let maximumPayloadBytes: number = emptyPayloadBytes + Math.max(0, fields.length - 1);

			for (const field of fields) {
				maximumPayloadBytes += this.getMaximumStorageJsonBytes(field);
			}

			if (Math.ceil((maximumPayloadBytes * BASE64_OUTPUT_GROUP_SIZE) / BASE64_INPUT_GROUP_SIZE) > API_CONTROLLER_CURSOR_TOKEN_MAX_LENGTH) {
				throw ErrorException("CURSOR GET_LIST active order tuple can exceed the maximum cursor token length");
			}
		}
	}

	private static createPostgresParserProbe(input: string, expected: unknown): Readonly<[string, unknown]> {
		return Object.freeze<[string, unknown]>([input, expected]);
	}

	/**
	 * Builds the error of a failed route contract.
	 * @param {unknown} error - The contract failure
	 * @param {string} source - Route named in the error
	 * @returns {Error} The error naming the route, the failure and the testing guide
	 */
	private static createRouteError(error: unknown, source: string): Error {
		const reason: string = error instanceof Error ? error.message.replace(ERROR_EXCEPTION_PREFIX_PATTERN, "") : String(error);

		return ErrorException(`${source}: ${reason}. In tests, CURSOR needs a PostgreSQL DataSource: ${API_CONTROLLER_TESTING_GUIDE_URL}#cursor-controllers`);
	}

	private static getDriverType<E extends IApiBaseEntity>(repository: Repository<E>): string | undefined {
		const options: unknown = repository.manager.dataSource.options;
		const type: unknown = options && typeof options === "object" && "type" in options ? options.type : undefined;

		return typeof type === "string" ? type : undefined;
	}

	private static getMaximumStorageJsonBytes(field: TApiControllerGetListQueryCompiledOrderField): number {
		const storageContract: string = this.getStorageContract(field);

		if (storageContract === "BOOLEAN") {
			return BOOLEAN_JSON_MAXIMUM_BYTES;
		}

		if (storageContract === "INTEGER" || storageContract === "ENUM_NUMBER") {
			return NUMBER_JSON_MAXIMUM_BYTES;
		}

		if (storageContract === "BIGINT_STRING") {
			return SIGNED_BIGINT_JSON_MAXIMUM_BYTES;
		}

		if (storageContract === "UUID") {
			return UUID_TEXT_LENGTH + JSON_STRING_QUOTES_BYTES;
		}

		if (storageContract === "TIMESTAMPTZ") {
			return (ApiControllerGetListQueryIsExactCursorInstant(field) ? EXACT_TIMESTAMP_TEXT_LENGTH : TIMESTAMP_TEXT_LENGTH) + JSON_STRING_QUOTES_BYTES;
		}

		throw ErrorException(`CURSOR GET_LIST order field "${field.path}" has no bounded PostgreSQL CURSOR v1 storage contract`);
	}

	private static getOrderFields(plan: TApiControllerGetListQueryCompiledPlan): ReadonlyArray<TApiControllerGetListQueryCompiledOrderField> {
		return ApiControllerGetListQueryResolveCursorOrderFields(plan.order).map((fieldName: string): TApiControllerGetListQueryCompiledOrderField => {
			const field: TApiControllerGetListQueryCompiledOrderField | undefined = plan.order.serverFields[fieldName];

			if (!field) {
				throw ErrorException("CURSOR GET_LIST compiled order field is missing");
			}

			return field;
		});
	}

	private static getOrderFieldSequences(plan: TApiControllerGetListQueryCompiledPlan): ReadonlyArray<ReadonlyArray<TApiControllerGetListQueryCompiledOrderField>> {
		const tieBreakerFields: ReadonlyArray<string> = Object.freeze((plan.order.tieBreakers ?? []).map((entry: IApiControllerGetListQueryPlanOrderEntry): string => entry.field));
		const configuredSequences: Array<ReadonlyArray<string>> = [Object.freeze([...(plan.order.defaultOrder ?? []).map((entry: IApiControllerGetListQueryPlanOrderEntry): string => entry.field), ...tieBreakerFields])];

		for (const [fieldName, field] of Object.entries(plan.order.fields)) {
			if (field.isEnabled) {
				configuredSequences.push(Object.freeze([fieldName, ...tieBreakerFields]));
			}
		}

		return Object.freeze(
			configuredSequences.map((sequence: ReadonlyArray<string>): ReadonlyArray<TApiControllerGetListQueryCompiledOrderField> => {
				const seenFields: Set<string> = new Set<string>();
				const fields: Array<TApiControllerGetListQueryCompiledOrderField> = [];

				for (const fieldName of sequence) {
					if (seenFields.has(fieldName)) {
						continue;
					}

					const field: TApiControllerGetListQueryCompiledOrderField | undefined = plan.order.serverFields[fieldName];

					if (!field) {
						throw ErrorException("CURSOR GET_LIST compiled order field is missing");
					}

					seenFields.add(fieldName);
					fields.push(field);
				}

				return Object.freeze(fields);
			}),
		);
	}

	private static getStorageContract(field: TApiControllerGetListQueryCompiledOrderField): string {
		if (field.type === EApiPropertyDescribeType.BOOLEAN) {
			return "BOOLEAN";
		}

		if (field.type === EApiPropertyDescribeType.NUMBER) {
			if ("format" in field.metadata && field.metadata.format === EApiPropertyNumberType.INTEGER) {
				return "INTEGER";
			}

			throw ErrorException(`CURSOR GET_LIST numeric order field "${field.path}" is not supported by PostgreSQL CURSOR v1`);
		}

		if (field.type === EApiPropertyDescribeType.STRING) {
			if ("format" in field.metadata && field.metadata.format === EApiPropertyStringType.BIGINT_STRING) {
				return "BIGINT_STRING";
			}

			throw ErrorException(`CURSOR GET_LIST string order field "${field.path}" is not supported by PostgreSQL CURSOR v1`);
		}

		if (field.type === EApiPropertyDescribeType.ENUM) {
			const values: ReadonlyArray<number | string> = EnumValues("enum" in field.metadata ? field.metadata.enum : {});

			if (values.length > 0 && values.every((value: number | string): boolean => typeof value === "number" && Number.isSafeInteger(value))) {
				return "ENUM_NUMBER";
			}

			throw ErrorException(`CURSOR GET_LIST enum order field "${field.path}" is not supported by PostgreSQL CURSOR v1`);
		}

		if (field.type === EApiPropertyDescribeType.UUID) {
			return "UUID";
		}

		if (field.type === EApiPropertyDescribeType.DATE) {
			if ("format" in field.metadata && field.metadata.format === EApiPropertyDateType.DATE_TIME) {
				return "TIMESTAMPTZ";
			}

			throw ErrorException(`CURSOR GET_LIST date order field "${field.path}" is not supported by PostgreSQL CURSOR v1`);
		}

		throw ErrorException(`CURSOR GET_LIST order field "${field.path}" is not supported by PostgreSQL CURSOR v1`);
	}

	private static hasAfterLoad(subscriber: EntitySubscriberInterface<unknown>): boolean {
		const descriptor: PropertyDescriptor | undefined = ObjectFindPropertyDescriptor(subscriber, "afterLoad");

		return Boolean(descriptor && (!("value" in descriptor) || typeof descriptor.value === "function"));
	}

	private static hasCustomPostgresTypes<E extends IApiBaseEntity>(repository: Repository<E>): boolean {
		const options: unknown = repository.manager.dataSource.options;
		const extra: unknown = options && typeof options === "object" && "extra" in options ? options.extra : undefined;

		return Boolean(extra && typeof extra === "object" && Object.hasOwn(extra, "types"));
	}

	private static isApplicable<E>(subscriber: EntitySubscriberInterface<unknown>, target: EntityTarget<E>): boolean {
		const descriptor: PropertyDescriptor | undefined = ObjectFindPropertyDescriptor(subscriber, "listenTo");

		if (!descriptor) {
			return true;
		}

		if (!("value" in descriptor) || typeof descriptor.value !== "function") {
			throw ErrorException("CURSOR GET_LIST TypeORM subscriber listenTo must be a data method");
		}

		const listenedTarget: unknown = Reflect.apply(descriptor.value as (...arguments_: Array<unknown>) => unknown, subscriber, []);

		if (!listenedTarget || listenedTarget === Object || listenedTarget === target) {
			return true;
		}

		return typeof listenedTarget === "function" && typeof target === "function" && this.isConstructorAncestor(listenedTarget, target);
	}

	private static isConstructorAncestor(ancestor: object, target: object): boolean {
		let current: null | object = Object.getPrototypeOf(target) as null | object;

		while (current) {
			if (current === ancestor) {
				return true;
			}

			current = Object.getPrototypeOf(current) as null | object;
		}

		return false;
	}

	private static isPostgresBinaryMode<E extends IApiBaseEntity>(repository: Repository<E>): boolean {
		const dataSource: Repository<E>["manager"]["dataSource"] = repository.manager.dataSource;
		const extra: unknown = dataSource.options && typeof dataSource.options === "object" && "extra" in dataSource.options ? dataSource.options.extra : undefined;
		const extraBinary: unknown = extra && typeof extra === "object" && "binary" in extra ? extra.binary : undefined;
		const driver: unknown = dataSource.driver;
		const postgres: unknown = driver && typeof driver === "object" && "postgres" in driver ? driver.postgres : undefined;
		const postgresDefaults: unknown = postgres && typeof postgres === "object" && "defaults" in postgres ? postgres.defaults : undefined;
		const defaultBinary: unknown = postgresDefaults && typeof postgresDefaults === "object" && "binary" in postgresDefaults ? postgresDefaults.binary : undefined;

		return Boolean(extraBinary) || Boolean(defaultBinary);
	}

	private static isPostgresParserResultExact(actual: unknown, expected: unknown): boolean {
		return expected instanceof Date ? actual instanceof Date && actual.getTime() === expected.getTime() : Object.is(actual, expected);
	}

	private static normalizeActiveStorageType<E extends IApiBaseEntity>(repository: Repository<E>, column: TTypeOrmColumnMetadata): string {
		const driver: unknown = repository.manager.dataSource.driver;
		const normalizeType: unknown = driver && typeof driver === "object" && "normalizeType" in driver ? driver.normalizeType : undefined;

		if (typeof normalizeType !== "function") {
			throw ErrorException("CURSOR GET_LIST active database driver cannot prove its storage type");
		}

		const normalized: unknown = Reflect.apply(normalizeType, driver, [column]);

		if (typeof normalized !== "string" || normalized.length === 0) {
			throw ErrorException("CURSOR GET_LIST active database driver returned an invalid storage type");
		}

		return normalized.trim().toLowerCase();
	}

	private static normalizeDeclaredColumnType(type: unknown): string {
		if (type === Boolean) {
			return "boolean-constructor";
		}

		if (type === Date) {
			return "date-constructor";
		}

		if (type === Number) {
			return "number-constructor";
		}

		if (type === String) {
			return "string-constructor";
		}

		return typeof type === "string" ? type.trim().toLowerCase() : "unknown";
	}

	/**
	 * Reads the physical precision of a timestamptz column from information_schema, once per DataSource and column that exists.
	 * @param {DataSource} dataSource - Initialized PostgreSQL DataSource
	 * @param {EntityMetadata} metadata - Metadata of the entity whose table holds the column
	 * @param {TTypeOrmColumnMetadata} column - Column to read
	 * @returns {Promise<null | number>} The precision, or null when the table has no such column
	 */
	private static readPhysicalPrecision(dataSource: DataSource, metadata: EntityMetadata, column: TTypeOrmColumnMetadata): Promise<null | number> {
		let precisions: Map<string, Promise<null | number>> | undefined = PHYSICAL_TIMESTAMP_PRECISIONS.get(dataSource);

		if (!precisions) {
			precisions = new Map<string, Promise<null | number>>();
			PHYSICAL_TIMESTAMP_PRECISIONS.set(dataSource, precisions);
		}

		const schema: null | string = metadata.schema ?? null;
		const key: string = JSON.stringify([schema, metadata.tableName, column.databaseName]);
		let precision: Promise<null | number> | undefined = precisions.get(key);

		if (!precision) {
			const cache: Map<string, Promise<null | number>> = precisions;

			// An unqualified table resolves through the search path, as TypeORM's own statements do.
			precision = dataSource.query(`SELECT datetime_precision::int AS "precision" FROM information_schema.columns WHERE table_schema = COALESCE($1::text, current_schema()) AND table_name = $2 AND column_name = $3`, [schema, metadata.tableName, column.databaseName]).then((rows: unknown): null | number => {
				const row: unknown = Array.isArray(rows) ? (rows as Array<unknown>)[0] : undefined;
				const value: unknown = row && typeof row === "object" ? (row as Record<string, unknown>).precision : undefined;

				return typeof value === "number" ? value : null;
			});
			cache.set(key, precision);
			// A failed read, or a column the table does not have yet, is read again by the next check, so a passing outage or a later migration does not fix the answer.
			precision.then(
				(value: null | number): void => {
					if (value === null) {
						cache.delete(key);
					}
				},
				(): void => {
					cache.delete(key);
				},
			);
		}

		return precision;
	}
}
