import "reflect-metadata";

import type { ExceptionFilter, INestApplication, NestInterceptor } from "@nestjs/common";
import type { OpenAPIObject } from "@nestjs/swagger";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedMySqlContainer } from "@testcontainers/mysql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { StartedTestContainer } from "testcontainers";
import type { TApiFunctionCreateProperties, TApiFunctionUpdateProperties, TApiSubscriberFunctionAfterCreateContext, TApiSubscriberFunctionAfterUpdateContext, TApiSubscriberFunctionBeforeCreateContext, TApiSubscriberFunctionBeforeUpdateContext } from "../../src/index";
import type { Relation, Repository } from "typeorm";

import { HttpStatus, Inject, Injectable, ValidationPipe } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { ExpressAdapter } from "@nestjs/platform-express";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { MySqlContainer } from "@testcontainers/mysql";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Ajv } from "ajv";
import addFormats from "ajv-formats";
import { GenericContainer, Wait } from "testcontainers";
import { Expose } from "class-transformer";
import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiFunctionSubscriber, ApiFunctionSubscriberBase, ApiPropertyDescribe, ApiPropertyString, ApiService, ApiServiceBase, ApiServiceObservable, ApiSubscriberModule, CorrelationIDResponseBodyExceptionFilter, CorrelationIDResponseBodyInterceptor, EApiControllerRequestTarget, EApiControllerRequestTransformerType, EApiDtoType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType, LoggerUtility } from "../../src/index";

type TDatabase = "mariadb" | "mysql" | "postgres" | "sqlite";

const MARIADB_PASSWORD: string = "secret";
const MYSQL_PORT: number = 3306;

const OWNER_ITEM: string = "owner-item";
const OWNER_NOTE: string = "owner-note";
const OWNER_TASK: string = "owner-task";
const OWNER_MISSING: string = "owner-missing";
const ITEM: string = "item-1";
const NOTE: string = "note-1";
const TASK: string = "task-1";
// Names that make the function subscriber of tasks rewrite ownerId: to a missing row, or to another existing row
const REWRITE_MISSING: string = "rewrite-missing";
const REWRITE_EXISTING: string = "rewrite-existing";
const REWRITE_AFTER: string = "rewrite-after";

const describeText: PropertyDecorator = ApiPropertyDescribe({ description: "text", exampleValue: "value", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING });
const describeRelation: PropertyDecorator = ApiPropertyDescribe({ description: "relation", type: EApiPropertyDescribeType.RELATION });

@Entity("fk_owners")
class FkOwnerEntity {
	@describeText
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public name!: string;
}

// The composite foreign key target
@Entity("fk_sites")
class FkSiteEntity {
	@describeText
	@PrimaryColumn({ length: 32, type: "varchar" })
	public regionCode!: string;

	@describeText
	@PrimaryColumn({ length: 32, type: "varchar" })
	public siteCode!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public name!: string;
}

@Entity("fk_items")
class FkItemEntity {
	@describeText
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public name!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public ownerId!: string;

	@describeRelation
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => FkOwnerEntity, { nullable: false, onDelete: "RESTRICT" })
	public owner?: Relation<FkOwnerEntity>;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public regionCode!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public siteCode!: string;

	@describeRelation
	@JoinColumn([
		{ name: "regionCode", referencedColumnName: "regionCode" },
		{ name: "siteCode", referencedColumnName: "siteCode" },
	])
	@ManyToOne(() => FkSiteEntity, { nullable: false, onDelete: "RESTRICT" })
	public site?: Relation<FkSiteEntity>;
}

// The entity with an eager relation
@Entity("fk_notes")
class FkNoteEntity {
	@describeText
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public name!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public ownerId!: string;

	@describeRelation
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => FkOwnerEntity, { eager: true, nullable: false, onDelete: "RESTRICT" })
	public owner?: Relation<FkOwnerEntity>;
}

// The entity with two foreign keys over one column each, whose function subscriber can rewrite one of them
@Entity("fk_tasks")
class FkTaskEntity {
	@describeText
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public name!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public ownerId!: string;

	@describeRelation
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => FkOwnerEntity, { nullable: false, onDelete: "RESTRICT" })
	public owner?: Relation<FkOwnerEntity>;

	@Column({ length: 32, type: "varchar" })
	@describeText
	public reviewerId!: string;

	@describeRelation
	@JoinColumn({ name: "reviewerId" })
	@ManyToOne(() => FkOwnerEntity, { nullable: false, onDelete: "RESTRICT" })
	public reviewer?: Relation<FkOwnerEntity>;
}

const ENTITIES: Array<new () => unknown> = [FkOwnerEntity, FkSiteEntity, FkItemEntity, FkNoteEntity, FkTaskEntity];

@Injectable()
@ApiService({ entity: FkOwnerEntity })
class FkOwnerService extends ApiServiceBase<FkOwnerEntity> {
	@InjectRepository(FkOwnerEntity)
	public readonly repository!: Repository<FkOwnerEntity>;
}

@Injectable()
@ApiService({ entity: FkSiteEntity })
class FkSiteService extends ApiServiceBase<FkSiteEntity> {
	@InjectRepository(FkSiteEntity)
	public readonly repository!: Repository<FkSiteEntity>;
}

@Injectable()
@ApiService({ entity: FkItemEntity })
class FkItemService extends ApiServiceBase<FkItemEntity> {
	@InjectRepository(FkItemEntity)
	public readonly repository!: Repository<FkItemEntity>;
}

@Injectable()
@ApiService({ entity: FkNoteEntity })
class FkNoteService extends ApiServiceBase<FkNoteEntity> {
	@InjectRepository(FkNoteEntity)
	public readonly repository!: Repository<FkNoteEntity>;
}

@Injectable()
@ApiServiceObservable()
@ApiService({ entity: FkTaskEntity })
class FkTaskService extends ApiServiceBase<FkTaskEntity> {
	@InjectRepository(FkTaskEntity)
	public readonly repository!: Repository<FkTaskEntity>;
}

/**
 * Rewrites the owner a task body names, as a function subscriber may, so the value written is not the value the client sent: only the ownerId column to a missing row, or the column and its relation to another existing row.
 * @param {T} properties - Properties the function writes.
 * @returns {T | undefined} The rewritten properties, or undefined to keep them.
 */
function rewriteTaskOwner<T extends { name?: unknown }>(properties: T): T | undefined {
	if (properties.name === REWRITE_MISSING) {
		return { ...properties, ownerId: OWNER_MISSING };
	}

	if (properties.name === REWRITE_EXISTING) {
		return { ...properties, owner: OWNER_NOTE, ownerId: OWNER_NOTE };
	}

	return undefined;
}

/**
 * Writes the reviewer of a task again once its own write succeeded, as an after function subscriber may: to a missing row, so that write fails after the write statement whose values the client sent.
 * @param {TApiSubscriberFunctionAfterCreateContext<FkTaskEntity>} context - Context of the after subscriber.
 * @param {string} [storedName] - Name to put back first: a generated PATCH runs without a transaction, so the update it made stays when a later step fails.
 * @returns {Promise<undefined>} Nothing, so the result stays.
 */
async function rewriteTaskReviewerAfter(context: TApiSubscriberFunctionAfterCreateContext<FkTaskEntity>, storedName?: string): Promise<undefined> {
	if (context.result.name === REWRITE_AFTER) {
		if (storedName !== undefined) {
			await context.DATA.repository.update({ id: context.result.id }, { name: storedName });
		}

		await context.DATA.repository.update({ id: context.result.id }, { reviewerId: OWNER_MISSING });
	}

	return undefined;
}

@Injectable()
@ApiFunctionSubscriber({ entity: FkTaskEntity })
class FkTaskOwnerSubscriber extends ApiFunctionSubscriberBase<FkTaskEntity> {
	public async onAfterCreate(context: TApiSubscriberFunctionAfterCreateContext<FkTaskEntity>): Promise<FkTaskEntity | undefined> {
		return await rewriteTaskReviewerAfter(context);
	}

	public async onAfterUpdate(context: TApiSubscriberFunctionAfterUpdateContext<FkTaskEntity>): Promise<FkTaskEntity | undefined> {
		return await rewriteTaskReviewerAfter(context, "task");
	}

	public async onBeforeCreate(context: TApiSubscriberFunctionBeforeCreateContext<FkTaskEntity>): Promise<TApiFunctionCreateProperties<FkTaskEntity> | undefined> {
		return rewriteTaskOwner(context.result as TApiFunctionCreateProperties<FkTaskEntity> & { name?: unknown });
	}

	public async onBeforeUpdate(context: TApiSubscriberFunctionBeforeUpdateContext<FkTaskEntity>): Promise<TApiFunctionUpdateProperties<FkTaskEntity> | undefined> {
		return rewriteTaskOwner(context.result as TApiFunctionUpdateProperties<FkTaskEntity> & { name?: unknown });
	}
}

const describeWireText = (description: string, isRequired: boolean = true): PropertyDecorator => ApiPropertyString({ description, entity: FkNoteEntity, exampleValue: "value", format: EApiPropertyStringType.STRING, isRequired, maxLength: 32, minLength: 1, pattern: "/^.+$/" });

// A body DTO that sends the foreign key column under another name
class FkRenamedNoteBodyDto {
	@describeWireText("id")
	public id!: string;

	@describeWireText("name")
	public name!: string;

	@describeWireText("ownerId")
	@Expose({ name: "owner_ref" })
	public ownerId!: string;
}

// A body DTO without the foreign key column, which the route sets itself
class FkStampedNoteBodyDto {
	@describeWireText("id")
	public id!: string;

	@describeWireText("name")
	public name!: string;
}

const CREATE_ONLY = { [EApiRouteType.DELETE]: { generation: { isEnabled: false } }, [EApiRouteType.GET_LIST]: { generation: { isEnabled: false } }, [EApiRouteType.PARTIAL_UPDATE]: { generation: { isEnabled: false } }, [EApiRouteType.UPDATE]: { generation: { isEnabled: false } } } as const;

@ApiController<FkNoteEntity>({ entity: FkNoteEntity, name: "FkRenamedNotes", path: "fk-renamed-notes", routes: { ...CREATE_ONLY, [EApiRouteType.CREATE]: { dto: { [EApiDtoType.BODY]: FkRenamedNoteBodyDto } } } } as never)
class FkRenamedNoteController {
	public constructor(@Inject(FkNoteService) public readonly service: FkNoteService) {}
}

@ApiController<FkNoteEntity>({
	entity: FkNoteEntity,
	name: "FkStampedNotes",
	path: "fk-stamped-notes",
	routes: { ...CREATE_ONLY, [EApiRouteType.CREATE]: { dto: { [EApiDtoType.BODY]: FkStampedNoteBodyDto }, request: { [EApiControllerRequestTarget.BODY]: { transformers: [{ key: "ownerId", shouldSetValueEvenIfMissing: true, type: EApiControllerRequestTransformerType.STATIC, value: OWNER_MISSING }] } } } },
} as never)
class FkStampedNoteController {
	public constructor(@Inject(FkNoteService) public readonly service: FkNoteService) {}
}

@ApiController<FkOwnerEntity>({ entity: FkOwnerEntity, name: "FkOwners", path: "fk-owners", routes: {} })
class FkOwnerController {
	public constructor(@Inject(FkOwnerService) public readonly service: FkOwnerService) {}
}

@ApiController<FkSiteEntity>({ entity: FkSiteEntity, name: "FkSites", path: "fk-sites", routes: {} })
class FkSiteController {
	public constructor(@Inject(FkSiteService) public readonly service: FkSiteService) {}
}

@ApiController<FkItemEntity>({ entity: FkItemEntity, name: "FkItems", path: "fk-items", routes: {} })
class FkItemController {
	public constructor(@Inject(FkItemService) public readonly service: FkItemService) {}
}

@ApiController<FkNoteEntity>({ entity: FkNoteEntity, name: "FkNotes", path: "fk-notes", routes: {} })
class FkNoteController {
	public constructor(@Inject(FkNoteService) public readonly service: FkNoteService) {}
}

@ApiController<FkTaskEntity>({ entity: FkTaskEntity, name: "FkTasks", path: "fk-tasks", routes: {} })
class FkTaskController {
	public constructor(@Inject(FkTaskService) public readonly service: FkTaskService) {}
}

interface IRefusalCase {
	body?: Record<string, unknown>;
	// Class name of the refused entity, which the code and the log name
	entityName: string;
	method: "DELETE" | "PATCH" | "POST" | "PUT";
	name: string;
	// The OpenAPI path of the route, with the values of its path parameters
	path: string;
	pathValues?: Record<string, string>;
	// The body property a driver that names the constraint answers in details.property; SQLite names none
	property?: string;
	// The table the foreign key references, which the PostgreSQL log names as referencedTable
	referencedTable: string;
	status: HttpStatus.BAD_REQUEST | HttpStatus.CONFLICT;
	// The table that holds the foreign key, which the PostgreSQL log names as table
	table: string;
}

// A full body names each required relation, and its own columns name the same row
const itemBody = (ownerId: string, regionCode: string, siteCode: string): Record<string, unknown> => ({ name: "item", owner: ownerId, ownerId, regionCode, site: { regionCode, siteCode }, siteCode });
const noteBody = (ownerId: string): Record<string, unknown> => ({ name: "note", owner: ownerId, ownerId });

const CASES: ReadonlyArray<IRefusalCase> = [
	{ entityName: "FkOwnerEntity", method: "DELETE", name: "DELETE of a row an item still references", path: "/fk-owners/{id}", pathValues: { id: OWNER_ITEM }, referencedTable: "fk_owners", status: HttpStatus.CONFLICT, table: "fk_items" },
	{ entityName: "FkOwnerEntity", method: "DELETE", name: "DELETE of a row only an eager relation still references", path: "/fk-owners/{id}", pathValues: { id: OWNER_NOTE }, referencedTable: "fk_owners", status: HttpStatus.CONFLICT, table: "fk_notes" },
	{ entityName: "FkSiteEntity", method: "DELETE", name: "DELETE of a row a composite foreign key still references", path: "/fk-sites/{regionCode}/{siteCode}", pathValues: { regionCode: "r1", siteCode: "s1" }, referencedTable: "fk_sites", status: HttpStatus.CONFLICT, table: "fk_items" },
	{ body: { ...itemBody(OWNER_MISSING, "r1", "s1"), id: "item-new" }, entityName: "FkItemEntity", method: "POST", name: "POST naming a missing row", path: "/fk-items", property: "ownerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_items" },
	{ body: itemBody(OWNER_MISSING, "r1", "s1"), entityName: "FkItemEntity", method: "PUT", name: "PUT naming a missing row", path: "/fk-items/{id}", pathValues: { id: ITEM }, property: "ownerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_items" },
	{ body: { ownerId: OWNER_MISSING }, entityName: "FkItemEntity", method: "PATCH", name: "PATCH naming a missing row", path: "/fk-items/{id}", pathValues: { id: ITEM }, property: "ownerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_items" },
	{ body: { ...itemBody(OWNER_ITEM, "r9", "s9"), id: "item-new" }, entityName: "FkItemEntity", method: "POST", name: "POST naming a missing row through a composite foreign key", path: "/fk-items", referencedTable: "fk_sites", status: HttpStatus.BAD_REQUEST, table: "fk_items" },
	{ body: itemBody(OWNER_ITEM, "r9", "s9"), entityName: "FkItemEntity", method: "PUT", name: "PUT naming a missing row through a composite foreign key", path: "/fk-items/{id}", pathValues: { id: ITEM }, referencedTable: "fk_sites", status: HttpStatus.BAD_REQUEST, table: "fk_items" },
	{ body: { regionCode: "r9", siteCode: "s9" }, entityName: "FkItemEntity", method: "PATCH", name: "PATCH naming a missing row through a composite foreign key", path: "/fk-items/{id}", pathValues: { id: ITEM }, referencedTable: "fk_sites", status: HttpStatus.BAD_REQUEST, table: "fk_items" },
	{ body: { owner: OWNER_MISSING }, entityName: "FkItemEntity", method: "PATCH", name: "PATCH naming a missing row through the relation alone", path: "/fk-items/{id}", pathValues: { id: ITEM }, property: "owner", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_items" },
	{ body: { id: "note-new", name: "note", owner_ref: OWNER_MISSING }, entityName: "FkNoteEntity", method: "POST", name: "POST naming a missing row through a renamed body property", path: "/fk-renamed-notes", property: "owner_ref", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_notes" },
	{ body: { id: "note-new", name: "note" }, entityName: "FkNoteEntity", method: "POST", name: "POST whose missing row the route sets itself", path: "/fk-stamped-notes", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_notes" },
	{ body: { ...noteBody(OWNER_MISSING), id: "note-new" }, entityName: "FkNoteEntity", method: "POST", name: "POST of an entity with an eager relation naming a missing row", path: "/fk-notes", property: "ownerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_notes" },
	{ body: noteBody(OWNER_MISSING), entityName: "FkNoteEntity", method: "PUT", name: "PUT of an entity with an eager relation naming a missing row", path: "/fk-notes/{id}", pathValues: { id: NOTE }, property: "ownerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_notes" },
	{ body: { ownerId: OWNER_MISSING }, entityName: "FkNoteEntity", method: "PATCH", name: "PATCH of an entity with an eager relation naming a missing row", path: "/fk-notes/{id}", pathValues: { id: NOTE }, property: "ownerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_notes" },
	// The client names existing rows, and a function subscriber writes a missing one: the refusal cannot blame what the client sent
	{ body: { id: "task-new", name: REWRITE_MISSING, owner: OWNER_TASK, ownerId: OWNER_TASK, reviewer: OWNER_TASK, reviewerId: OWNER_TASK }, entityName: "FkTaskEntity", method: "POST", name: "POST whose function subscriber rewrites the foreign key to a missing row", path: "/fk-tasks", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_tasks" },
	{ body: { name: REWRITE_MISSING, ownerId: OWNER_TASK }, entityName: "FkTaskEntity", method: "PATCH", name: "PATCH whose function subscriber rewrites the foreign key to a missing row", path: "/fk-tasks/{id}", pathValues: { id: TASK }, referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_tasks" },
	// A function subscriber replaces the missing ownerId the client sent with an existing row, and the other foreign key names a missing row: only that one is named
	{ body: { id: "task-new", name: REWRITE_EXISTING, owner: OWNER_MISSING, ownerId: OWNER_MISSING, reviewer: OWNER_MISSING, reviewerId: OWNER_MISSING }, entityName: "FkTaskEntity", method: "POST", name: "POST whose function subscriber rewrites one foreign key while another names a missing row", path: "/fk-tasks", property: "reviewerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_tasks" },
	{ body: { name: REWRITE_EXISTING, ownerId: OWNER_MISSING, reviewerId: OWNER_MISSING }, entityName: "FkTaskEntity", method: "PATCH", name: "PATCH whose function subscriber rewrites one foreign key while another names a missing row", path: "/fk-tasks/{id}", pathValues: { id: TASK }, property: "reviewerId", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_tasks" },
	// The client's values are valid and written: an after function subscriber's own later write names the missing row, so no property is named
	{ body: { id: "task-new", name: REWRITE_AFTER, owner: OWNER_TASK, ownerId: OWNER_TASK, reviewer: OWNER_TASK, reviewerId: OWNER_TASK }, entityName: "FkTaskEntity", method: "POST", name: "POST whose after function subscriber writes a missing row once the insert succeeded", path: "/fk-tasks", referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_tasks" },
	{ body: { name: REWRITE_AFTER, reviewerId: OWNER_TASK }, entityName: "FkTaskEntity", method: "PATCH", name: "PATCH whose after function subscriber writes a missing row once the update succeeded", path: "/fk-tasks/{id}", pathValues: { id: TASK }, referencedTable: "fk_owners", status: HttpStatus.BAD_REQUEST, table: "fk_tasks" },
];

// Driver text the body must not carry: table and constraint names, column names and every key value the cases use
const LEAK_PATTERN: RegExp = /fk_|FK_|ownerId|reviewerId|regionCode|siteCode|owner-|item-|note-|task-|r1|s1|r9|s9|referenced from|not present|foreign key constraint/u;

/**
 * The schema names each driver gives to the log: PostgreSQL names the referencing table and its columns, or the referenced columns of a row still referenced, and the referenced table; SQLite names no constraint, table or column.
 * @param {TDatabase} database - Database of the run.
 * @param {IRefusalCase} refusalCase - Refused request.
 * @returns {RegExp} The end of the log line.
 */
function logEvidence(database: TDatabase, refusalCase: IRefusalCase): RegExp {
	if (database === "postgres") {
		const columns: string = refusalCase.status === HttpStatus.CONFLICT ? '"referencedField":"[^"]+"' : '"field":"[^"]+"';

		return new RegExp(`errorType=QueryFailedError sqlState=23503 details=\\{"constraint":"FK_[^"]+",${columns},"referencedTable":"${refusalCase.referencedTable}","table":"${refusalCase.table}"\\}$`, "u");
	}

	if (database === "sqlite") {
		return /errorType=QueryFailedError details=\{\}$/u;
	}

	// MySQL and MariaDB name the table that holds the foreign key in front of the constraint
	return new RegExp(`errorType=QueryFailedError details=\\{"constraint":"FK_[^"]+"(?:,"(?:field|referencedField|referencedTable)":"[^"]+")*,"table":"${refusalCase.table}"\\}$`, "u");
}

// Key values the cases send or store, which the log must not quote
const LOG_VALUE_PATTERN: RegExp = /owner-|item-|note-|task-|"r1|"s1|r9|s9|"detail"|"value"/u;

interface ISetup {
	createFilters: (application: INestApplication) => Array<ExceptionFilter>;
	createInterceptors: () => Array<NestInterceptor>;
	hasCorrelationFields: boolean;
}

const SETUPS: Array<[string, ISetup]> = [
	["without the correlation interceptor and filter", { createFilters: (): Array<ExceptionFilter> => [], createInterceptors: (): Array<NestInterceptor> => [], hasCorrelationFields: false }],
	["with the correlation interceptor and filter", { createFilters: (application: INestApplication): Array<ExceptionFilter> => [new CorrelationIDResponseBodyExceptionFilter(application.get(HttpAdapterHost))], createInterceptors: (): Array<NestInterceptor> => [new CorrelationIDResponseBodyInterceptor()], hasCorrelationFields: true }],
];

const ADAPTERS: Array<[string, () => ExpressAdapter | FastifyAdapter]> = [
	["Fastify", (): FastifyAdapter => new FastifyAdapter()],
	["Express", (): ExpressAdapter => new ExpressAdapter()],
];

/**
 * Drops OpenAPI `nullable: false`, its default, which Ajv rejects next to a schema combinator.
 * @param {unknown} value - OpenAPI schema fragment.
 * @returns {unknown} The fragment without `nullable: false`.
 */
function withoutNonNullableFlags(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((item: unknown): unknown => withoutNonNullableFlags(item));
	}

	if (value === null || typeof value !== "object") {
		return value;
	}

	return Object.fromEntries(
		Object.entries(value)
			.filter(([key, item]: [string, unknown]): boolean => key !== "nullable" || item !== false)
			.map(([key, item]: [string, unknown]): [string, unknown] => [key, withoutNonNullableFlags(item)]),
	);
}

const startMariaDb = async (): Promise<StartedTestContainer> =>
	await new GenericContainer("mariadb:11")
		.withEnvironment({ MARIADB_DATABASE: "fkrefusal", MARIADB_ROOT_PASSWORD: MARIADB_PASSWORD })
		.withExposedPorts(MYSQL_PORT)
		// The image first runs a temporary server on port 0 to initialize the database.
		.withWaitStrategy(Wait.forLogMessage(/port: 3306\s/u))
		.withStartupTimeout(240_000)
		.start();

describe.each<{ database: TDatabase; databaseName: string }>([
	{ database: "postgres", databaseName: "PostgreSQL 17" },
	{ database: "mysql", databaseName: "MySQL 8.4" },
	{ database: "mariadb", databaseName: "MariaDB 11" },
	{ database: "sqlite", databaseName: "SQLite" },
])("foreign key refusals of generated routes on $databaseName (E2E)", ({ database }: { database: TDatabase; databaseName: string }) => {
	let mariaDbContainer: StartedTestContainer | undefined;
	let mysqlContainer: StartedMySqlContainer | undefined;
	let postgresContainer: StartedPostgreSqlContainer | undefined;

	const connection = (): TypeOrmModuleOptions => {
		if (mariaDbContainer) {
			return { database: "fkrefusal", dropSchema: true, entities: ENTITIES, host: mariaDbContainer.getHost(), password: MARIADB_PASSWORD, port: mariaDbContainer.getMappedPort(MYSQL_PORT), synchronize: true, type: "mysql", username: "root" };
		}

		if (mysqlContainer) {
			return { database: mysqlContainer.getDatabase(), dropSchema: true, entities: ENTITIES, extra: { allowPublicKeyRetrieval: true }, host: mysqlContainer.getHost(), password: mysqlContainer.getUserPassword(), port: mysqlContainer.getPort(), synchronize: true, type: "mysql", username: mysqlContainer.getUsername() };
		}

		if (postgresContainer) {
			return { dropSchema: true, entities: ENTITIES, synchronize: true, type: "postgres", url: postgresContainer.getConnectionUri() };
		}

		return { database: ":memory:", dropSchema: true, entities: ENTITIES, synchronize: true, type: "better-sqlite3" };
	};

	beforeAll(async () => {
		if (database === "postgres") {
			postgresContainer = await new PostgreSqlContainer("postgres:17-alpine").start();
		}

		if (database === "mysql") {
			mysqlContainer = await new MySqlContainer("mysql:8.4").start();
		}

		if (database === "mariadb") {
			mariaDbContainer = await startMariaDb();
		}
	}, 300_000);

	afterAll(async () => {
		await postgresContainer?.stop();
		await mysqlContainer?.stop();
		await mariaDbContainer?.stop();
	});

	describe.each(ADAPTERS)("on %s", (_adapterName: string, createAdapter: () => ExpressAdapter | FastifyAdapter) => {
		describe.each(SETUPS)("%s", (_setupName: string, setup: ISetup) => {
			let app: INestApplication | undefined;
			let ajv: Ajv;
			let baseUrl: string;
			let document: OpenAPIObject;

			const readStored = async (): Promise<unknown> => {
				const owners: Repository<FkOwnerEntity> = app!.get(FkOwnerService).repository;
				const { manager } = owners;

				return {
					items: await manager.find(FkItemEntity, { order: { id: "ASC" } }),
					notes: await manager.find(FkNoteEntity, { loadEagerRelations: false, order: { id: "ASC" } }),
					owners: await manager.find(FkOwnerEntity, { order: { id: "ASC" } }),
					sites: await manager.find(FkSiteEntity, { order: { regionCode: "ASC", siteCode: "ASC" } }),
					tasks: await manager.find(FkTaskEntity, { order: { id: "ASC" } }),
				};
			};

			const STORED: unknown = {
				items: [{ id: ITEM, name: "item", ownerId: OWNER_ITEM, regionCode: "r1", siteCode: "s1" }],
				notes: [{ id: NOTE, name: "note", ownerId: OWNER_NOTE }],
				owners: [
					{ id: OWNER_ITEM, name: "item owner" },
					{ id: OWNER_NOTE, name: "note owner" },
					{ id: OWNER_TASK, name: "task owner" },
				],
				sites: [{ name: "site", regionCode: "r1", siteCode: "s1" }],
				tasks: [{ id: TASK, name: "task", ownerId: OWNER_TASK, reviewerId: OWNER_TASK }],
			};

			beforeAll(async () => {
				const moduleReference = await Test.createTestingModule({
					controllers: [FkOwnerController, FkSiteController, FkItemController, FkNoteController, FkRenamedNoteController, FkStampedNoteController, FkTaskController],
					imports: [TypeOrmModule.forRoot(connection()), TypeOrmModule.forFeature(ENTITIES), ApiAuthorizationModule.forRoot({}), ApiSubscriberModule],
					providers: [FkOwnerService, FkSiteService, FkItemService, FkNoteService, FkTaskService, FkTaskOwnerSubscriber],
				}).compile();

				app = moduleReference.createNestApplication(createAdapter(), { logger: false });
				app.useGlobalPipes(new ValidationPipe({ transform: true }));
				app.useGlobalInterceptors(...setup.createInterceptors());
				app.useGlobalFilters(...setup.createFilters(app));
				await app.listen(0, "127.0.0.1");
				baseUrl = (await app.getUrl()).replace("[::1]", "127.0.0.1");
				document = SwaggerModule.createDocument(app, new DocumentBuilder().build());

				const { manager } = app.get(FkOwnerService).repository;
				await manager.save(FkOwnerEntity, [
					{ id: OWNER_ITEM, name: "item owner" },
					{ id: OWNER_NOTE, name: "note owner" },
					{ id: OWNER_TASK, name: "task owner" },
				]);
				await manager.save(FkSiteEntity, { name: "site", regionCode: "r1", siteCode: "s1" });
				await manager.save(FkItemEntity, { id: ITEM, name: "item", ownerId: OWNER_ITEM, regionCode: "r1", siteCode: "s1" });
				await manager.save(FkNoteEntity, { id: NOTE, name: "note", ownerId: OWNER_NOTE });
				await manager.save(FkTaskEntity, { id: TASK, name: "task", ownerId: OWNER_TASK, reviewerId: OWNER_TASK });

				ajv = new Ajv({ allErrors: true, discriminator: false, strict: false });
				addFormats(ajv);
				ajv.addFormat("int64", true);
				ajv.addFormat("string", true);
				ajv.addSchema({ components: withoutNonNullableFlags(document.components) }, "openapi");
			}, 120_000);

			afterAll(async () => {
				await app?.close();
			});

			beforeEach(() => {
				if (vi.isMockFunction(LoggerUtility.prototype.verbose)) {
					vi.mocked(LoggerUtility.prototype.verbose).mockClear();
				} else {
					vi.spyOn(LoggerUtility.prototype, "verbose").mockImplementation(() => undefined);
				}
			});

			it("declares a 409 on generated DELETE, POST, PUT and PATCH, and a 400 on each", () => {
				for (const [path, method] of [
					["/fk-owners/{id}", "delete"],
					["/fk-sites/{regionCode}/{siteCode}", "delete"],
					["/fk-items", "post"],
					["/fk-items/{id}", "put"],
					["/fk-items/{id}", "patch"],
				] as const) {
					const responses: Record<string, unknown> | undefined = (document.paths[path] as Record<string, { responses: Record<string, unknown> }> | undefined)?.[method]?.responses;

					expect(Object.keys(responses ?? {}), `${method} ${path}`).toEqual(expect.arrayContaining(["400", "409"]));
				}
			});

			it.each(CASES.map((refusalCase: IRefusalCase): [string, IRefusalCase] => [refusalCase.name, refusalCase]))("%s answers the code-only body the route declares and logs only schema names", async (_name: string, refusalCase: IRefusalCase) => {
				const url: string = Object.entries(refusalCase.pathValues ?? {}).reduce((path: string, [key, value]: [string, string]): string => path.replace(`{${key}}`, encodeURIComponent(value)), refusalCase.path);
				const response: Response = await fetch(`${baseUrl}${url}`, { ...(refusalCase.body === undefined ? {} : { body: JSON.stringify(refusalCase.body), headers: { "content-type": "application/json" } }), method: refusalCase.method });
				const text: string = await response.text();
				const body: Record<string, unknown> = JSON.parse(text) as Record<string, unknown>;
				const { correlationID, timestamp, ...codes }: Record<string, unknown> = body;
				const isConflict: boolean = refusalCase.status === HttpStatus.CONFLICT;

				expect(response.status, text).toBe(refusalCase.status);
				const property: string | undefined = database === "sqlite" ? undefined : refusalCase.property;

				expect(codes).toEqual({ details: { ...(property === undefined ? {} : { property }), type: "FOREIGN_KEY_VIOLATION" }, error: isConflict ? "Conflict" : "Bad Request", message: `${refusalCase.entityName.toUpperCase()}_${isConflict ? "REFERENCED" : "REFERENCE_NOT_VALID"}`, statusCode: refusalCase.status });
				expect(correlationID !== undefined && timestamp !== undefined).toBe(setup.hasCorrelationFields);
				// The property is the client's own name for what it sent; nothing else of the driver reaches the body
				expect(text.replace(String(correlationID), "").replace(`"property":"${property ?? ""}"`, "")).not.toMatch(LEAK_PATTERN);

				const reference: string | undefined = (document.paths[refusalCase.path] as Record<string, { responses: Record<string, { content?: Record<string, { schema?: { $ref?: string } }> }> }>)[refusalCase.method.toLowerCase()]?.responses[String(refusalCase.status)]?.content?.["application/json"]?.schema?.$ref;

				expect(reference, `${refusalCase.method} ${refusalCase.path} ${String(refusalCase.status)}`).toBeDefined();

				const validate = ajv.getSchema(`openapi${reference ?? ""}`);

				expect(validate?.(body), JSON.stringify(validate?.errors)).toBe(true);

				const logged: Array<string> = vi
					.mocked(LoggerUtility.prototype.verbose)
					.mock.calls.map((call: Array<unknown>): unknown => call[0])
					.filter((line: unknown): line is string => typeof line === "string" && line.startsWith("Foreign key violation"));

				expect(logged).toHaveLength(1);
				expect(logged[0]).toContain(`Foreign key violation (${isConflict ? "still referenced" : "reference not valid"}) for entity ${refusalCase.entityName}: `);
				expect(logged[0]).toMatch(logEvidence(database, refusalCase));
				expect(logged[0]).not.toMatch(LOG_VALUE_PATTERN);
				expect(await readStored()).toEqual(STORED);
			});
		});
	});
});
