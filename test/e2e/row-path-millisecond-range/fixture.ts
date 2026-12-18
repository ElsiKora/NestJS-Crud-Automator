import "reflect-metadata";

import type { Logger, Relation, Repository } from "typeorm";

import { Injectable, Module } from "@nestjs/common";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, EApiFunctionTransactionMode, EApiFunctionType, EApiFunctionUpdatePersistenceMode, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../../src/index";

export type TRangeDriver = "mysql" | "postgres" | "sqlite";

export type TRangeFixture = {
	entities: Array<new () => object>;
	// A ledger whose rows load an eager owner, where the driver reads a joined row back by its exact key.
	joinedLedger?: { entity: new () => object; path: string; table: string };
	ledger: { entity: new () => object; path: string; table: string };
	module: new () => object;
};

export type TRangeStatement = { parameters: Array<unknown>; query: string };

const TEXT_PROPERTY: Parameters<typeof ApiPropertyDescribe>[0] = { description: "text", exampleValue: "value", format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING };
const CREATED_AT_PROPERTY: Parameters<typeof ApiPropertyDescribe>[0] = { format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE };
// A millisecond path cannot address a row for a write, so its controllers enable reads and CREATE only.
const READ_ROUTES: object = { [EApiRouteType.DELETE]: { generation: { isEnabled: false } }, [EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } }, [EApiRouteType.UPDATE]: { generation: { isEnabled: false } } };
const RELATION_PROPERTY: Parameters<typeof ApiPropertyDescribe>[0] = { description: "relation", type: EApiPropertyDescribeType.RELATION };
const PATCH_FUNCTIONS: Parameters<typeof ApiService>[0]["functions"] = { [EApiFunctionType.UPDATE]: { persistenceMode: EApiFunctionUpdatePersistenceMode.PATCH, transaction: { mode: EApiFunctionTransactionMode.REQUIRED } } };

/**
 * Records the statements TypeORM sends, so a test can ask PostgreSQL how it plans each one.
 */
export class RangeStatementLogger implements Logger {
	public isRecording: boolean = false;

	public readonly statements: Array<TRangeStatement> = [];

	/**
	 * Ignores a free log line.
	 */
	public log(): void {}

	/**
	 * Ignores a migration log line.
	 */
	public logMigration(): void {}

	/**
	 * Records one statement and its bound parameters while recording is on.
	 * @param {string} query - SQL text with placeholders.
	 * @param {Array<unknown>} [parameters] - Bound parameters.
	 */
	public logQuery(query: string, parameters?: Array<unknown>): void {
		if (this.isRecording) {
			this.statements.push({ parameters: parameters ?? [], query });
		}
	}

	/**
	 * Ignores a failed statement.
	 */
	public logQueryError(): void {}

	/**
	 * Ignores a slow statement.
	 */
	public logQuerySlow(): void {}

	/**
	 * Ignores a schema build log line.
	 */
	public logSchemaBuild(): void {}
}

// A ledger as Core keeps it: partitioned by UTC day, keyed by (id, createdAt), and createdAt a timestamptz with no declared precision, which PostgreSQL stores to the microsecond. The test creates the partitioned table itself.
@Entity({ name: "range_ledgers", synchronize: false })
export class RangePostgresLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ type: "timestamptz" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

// A tenant ledger whose row path puts the instant first and keeps precision 4, under a bound tenant.
@Entity("range_tenant_ledgers")
export class RangePostgresTenantLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public tenantId!: string;

	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 4, type: "timestamptz" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

// A writable ledger: precision 3 makes PostgreSQL round what it stores, now() included, to the millisecond, so the path matches the row exactly.
@Entity("range_milli_ledgers")
export class RangePostgresMilliLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ default: (): string => "now()", precision: 3, type: "timestamptz" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

@Entity("range_milli_patch_ledgers")
export class RangePostgresMilliPatchLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ default: (): string => "now()", precision: 3, type: "timestamptz" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

// SQLite keeps the text a datetime is given, so a datetime(6) row written by SQL holds microseconds.
@Entity("range_ledgers")
export class RangeSqliteLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "datetime" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

// MySQL keeps a datetime(6) as the wall-clock text it is given, which the connection writes and reads in UTC.
@Entity("range_ledgers")
export class RangeMysqlLedgerEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "datetime" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

// The owner each joined ledger row loads eagerly.
@Entity("range_owners")
export class RangeOwnerEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@Column({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

// The partitioned ledger's key with an eager owner: PostgreSQL pages the joined read by the key text.
@Entity("range_joined_ledgers")
export class RangePostgresJoinedLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ type: "timestamptz" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;

	@Column({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public ownerId!: string;

	@ApiPropertyDescribe(RELATION_PROPERTY)
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => RangeOwnerEntity, { eager: true, nullable: false })
	public owner?: Relation<RangeOwnerEntity>;
}

// SQLite binds the key text it read, so a joined datetime(6) read keeps every digit.
@Entity("range_joined_ledgers")
export class RangeSqliteJoinedLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "datetime" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;

	@Column({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public ownerId!: string;

	@ApiPropertyDescribe(RELATION_PROPERTY)
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => RangeOwnerEntity, { eager: true, nullable: false })
	public owner?: Relation<RangeOwnerEntity>;
}

// mysql2 binds a joined key as a Date, which drops the microseconds, so a GET by the millisecond of this ledger fails startup.
@Entity("range_joined_ledgers")
export class RangeMysqlJoinedLedgerEntity {
	@PrimaryColumn({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "datetime" })
	@ApiPropertyDescribe(CREATED_AT_PROPERTY)
	public createdAt!: Date;

	@Column({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;

	@Column({ length: 64, type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public ownerId!: string;

	@ApiPropertyDescribe(RELATION_PROPERTY)
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => RangeOwnerEntity, { eager: true, nullable: false })
	public owner?: Relation<RangeOwnerEntity>;
}

@Injectable()
@ApiService({ entity: RangePostgresLedgerEntity })
class RangePostgresLedgerService extends ApiServiceBase<RangePostgresLedgerEntity> {
	@InjectRepository(RangePostgresLedgerEntity)
	public readonly repository!: Repository<RangePostgresLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangePostgresTenantLedgerEntity })
class RangePostgresTenantLedgerService extends ApiServiceBase<RangePostgresTenantLedgerEntity> {
	@InjectRepository(RangePostgresTenantLedgerEntity)
	public readonly repository!: Repository<RangePostgresTenantLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangePostgresMilliLedgerEntity })
class RangePostgresMilliLedgerService extends ApiServiceBase<RangePostgresMilliLedgerEntity> {
	@InjectRepository(RangePostgresMilliLedgerEntity)
	public readonly repository!: Repository<RangePostgresMilliLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangePostgresMilliPatchLedgerEntity, functions: PATCH_FUNCTIONS })
class RangePostgresMilliPatchLedgerService extends ApiServiceBase<RangePostgresMilliPatchLedgerEntity> {
	@InjectRepository(RangePostgresMilliPatchLedgerEntity)
	public readonly repository!: Repository<RangePostgresMilliPatchLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangeSqliteLedgerEntity })
class RangeSqliteLedgerService extends ApiServiceBase<RangeSqliteLedgerEntity> {
	@InjectRepository(RangeSqliteLedgerEntity)
	public readonly repository!: Repository<RangeSqliteLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangeMysqlLedgerEntity })
class RangeMysqlLedgerService extends ApiServiceBase<RangeMysqlLedgerEntity> {
	@InjectRepository(RangeMysqlLedgerEntity)
	public readonly repository!: Repository<RangeMysqlLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangePostgresJoinedLedgerEntity })
class RangePostgresJoinedLedgerService extends ApiServiceBase<RangePostgresJoinedLedgerEntity> {
	@InjectRepository(RangePostgresJoinedLedgerEntity)
	public readonly repository!: Repository<RangePostgresJoinedLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangeSqliteJoinedLedgerEntity })
class RangeSqliteJoinedLedgerService extends ApiServiceBase<RangeSqliteJoinedLedgerEntity> {
	@InjectRepository(RangeSqliteJoinedLedgerEntity)
	public readonly repository!: Repository<RangeSqliteJoinedLedgerEntity>;
}

@Injectable()
@ApiService({ entity: RangeMysqlJoinedLedgerEntity })
class RangeMysqlJoinedLedgerService extends ApiServiceBase<RangeMysqlJoinedLedgerEntity> {
	@InjectRepository(RangeMysqlJoinedLedgerEntity)
	public readonly repository!: Repository<RangeMysqlJoinedLedgerEntity>;
}

@ApiController<RangePostgresJoinedLedgerEntity>({ entity: RangePostgresJoinedLedgerEntity, path: "joined-ledger", routes: READ_ROUTES })
class RangePostgresJoinedLedgerController {
	constructor(public readonly service: RangePostgresJoinedLedgerService) {}
}

@ApiController<RangeSqliteJoinedLedgerEntity>({ entity: RangeSqliteJoinedLedgerEntity, path: "joined-ledger", routes: READ_ROUTES })
class RangeSqliteJoinedLedgerController {
	constructor(public readonly service: RangeSqliteJoinedLedgerService) {}
}

@ApiController<RangeMysqlJoinedLedgerEntity>({ entity: RangeMysqlJoinedLedgerEntity, path: "joined-ledger", routes: READ_ROUTES })
class RangeMysqlJoinedLedgerController {
	constructor(public readonly service: RangeMysqlJoinedLedgerService) {}
}

@ApiController<RangePostgresLedgerEntity>({ entity: RangePostgresLedgerEntity, path: "ledger", routes: READ_ROUTES })
class RangePostgresLedgerController {
	constructor(public readonly service: RangePostgresLedgerService) {}
}

@ApiController<RangePostgresTenantLedgerEntity>({ entity: RangePostgresTenantLedgerEntity, path: "tenant/:tenant/ledger", pathScope: { parameters: [{ field: "tenantId", parameter: "tenant" }] }, routes: READ_ROUTES, rowPath: { fields: ["createdAt", "id"] } })
class RangePostgresTenantLedgerController {
	constructor(public readonly service: RangePostgresTenantLedgerService) {}
}

@ApiController<RangePostgresMilliLedgerEntity>({ entity: RangePostgresMilliLedgerEntity, path: "milli-ledger", routes: {} })
class RangePostgresMilliLedgerController {
	constructor(public readonly service: RangePostgresMilliLedgerService) {}
}

@ApiController<RangePostgresMilliPatchLedgerEntity>({ entity: RangePostgresMilliPatchLedgerEntity, path: "milli-patch-ledger", routes: {} })
class RangePostgresMilliPatchLedgerController {
	constructor(public readonly service: RangePostgresMilliPatchLedgerService) {}
}

@ApiController<RangeSqliteLedgerEntity>({ entity: RangeSqliteLedgerEntity, path: "ledger", routes: READ_ROUTES })
class RangeSqliteLedgerController {
	constructor(public readonly service: RangeSqliteLedgerService) {}
}

@ApiController<RangeMysqlLedgerEntity>({ entity: RangeMysqlLedgerEntity, path: "ledger", routes: READ_ROUTES })
class RangeMysqlLedgerController {
	constructor(public readonly service: RangeMysqlLedgerService) {}
}

const POSTGRES_ENTITIES: Array<new () => object> = [RangeOwnerEntity, RangePostgresJoinedLedgerEntity, RangePostgresLedgerEntity, RangePostgresMilliLedgerEntity, RangePostgresMilliPatchLedgerEntity, RangePostgresTenantLedgerEntity];
const SQLITE_ENTITIES: Array<new () => object> = [RangeOwnerEntity, RangeSqliteJoinedLedgerEntity, RangeSqliteLedgerEntity];

@Module({ controllers: [RangePostgresJoinedLedgerController, RangePostgresLedgerController, RangePostgresMilliLedgerController, RangePostgresMilliPatchLedgerController, RangePostgresTenantLedgerController], imports: [TypeOrmModule.forFeature(POSTGRES_ENTITIES)], providers: [RangePostgresJoinedLedgerService, RangePostgresLedgerService, RangePostgresMilliLedgerService, RangePostgresMilliPatchLedgerService, RangePostgresTenantLedgerService] })
class RangePostgresModule {}

@Module({ controllers: [RangeSqliteJoinedLedgerController, RangeSqliteLedgerController], imports: [TypeOrmModule.forFeature(SQLITE_ENTITIES)], providers: [RangeSqliteJoinedLedgerService, RangeSqliteLedgerService] })
class RangeSqliteModule {}

@Module({ controllers: [RangeMysqlLedgerController], imports: [TypeOrmModule.forFeature([RangeMysqlLedgerEntity])], providers: [RangeMysqlLedgerService] })
class RangeMysqlModule {}

// A module whose GET by the millisecond loads an eager owner on MySQL, which fails startup.
@Module({ controllers: [RangeMysqlJoinedLedgerController], imports: [TypeOrmModule.forFeature([RangeMysqlJoinedLedgerEntity, RangeOwnerEntity])], providers: [RangeMysqlJoinedLedgerService] })
export class RangeMysqlJoinedModule {}

export const RANGE_MYSQL_JOINED_ENTITIES: Array<new () => object> = [RangeMysqlJoinedLedgerEntity, RangeOwnerEntity];

export const RANGE_FIXTURES: Record<TRangeDriver, TRangeFixture> = {
	mysql: { entities: [RangeMysqlLedgerEntity], ledger: { entity: RangeMysqlLedgerEntity, path: "ledger", table: "range_ledgers" }, module: RangeMysqlModule },
	postgres: { entities: POSTGRES_ENTITIES, joinedLedger: { entity: RangePostgresJoinedLedgerEntity, path: "joined-ledger", table: "range_joined_ledgers" }, ledger: { entity: RangePostgresLedgerEntity, path: "ledger", table: "range_ledgers" }, module: RangePostgresModule },
	sqlite: { entities: SQLITE_ENTITIES, joinedLedger: { entity: RangeSqliteJoinedLedgerEntity, path: "joined-ledger", table: "range_joined_ledgers" }, ledger: { entity: RangeSqliteLedgerEntity, path: "ledger", table: "range_ledgers" }, module: RangeSqliteModule },
};

// Partitions of one UTC day each; the bounds carry their offset, so the session time zone cannot move them.
export const RANGE_POSTGRES_PARTITION_SQL: ReadonlyArray<string> = [
	`CREATE TABLE "range_ledgers" ("id" varchar NOT NULL, "createdAt" timestamptz NOT NULL, "name" varchar NOT NULL, PRIMARY KEY ("id", "createdAt")) PARTITION BY RANGE ("createdAt")`,
	`CREATE TABLE "range_ledgers_2026_01_14" PARTITION OF "range_ledgers" FOR VALUES FROM ('2026-01-14 00:00:00+00') TO ('2026-01-15 00:00:00+00')`,
	`CREATE TABLE "range_ledgers_2026_01_15" PARTITION OF "range_ledgers" FOR VALUES FROM ('2026-01-15 00:00:00+00') TO ('2026-01-16 00:00:00+00')`,
	`CREATE TABLE "range_ledgers_2026_01_16" PARTITION OF "range_ledgers" FOR VALUES FROM ('2026-01-16 00:00:00+00') TO ('2026-01-17 00:00:00+00')`,
];
