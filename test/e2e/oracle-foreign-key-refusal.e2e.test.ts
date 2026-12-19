import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { Relation, Repository } from "typeorm";
import type { IStartedOracle } from "./oracle/container";

import { HttpStatus, Inject, Injectable, ValidationPipe } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { Check, Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiDtoType, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType, LoggerUtility } from "../../src/index";
import { ORACLE_TEARDOWN_TIMEOUT, oracleConnection, startOracleContainer, stopOracleContainer } from "./oracle/container";

const OWNER: string = "owner-1";
const OWNER_MISSING: string = "owner-missing";
const ITEM: string = "item-1";

const describeText = (properties?: object): PropertyDecorator => ApiPropertyDescribe({ description: "text", exampleValue: "value", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^.+$/", properties, type: EApiPropertyDescribeType.STRING });
const describeRelation: PropertyDecorator = ApiPropertyDescribe({ description: "relation", type: EApiPropertyDescribeType.RELATION });

@Entity("ofk_owners")
class OfkOwnerEntity {
	@describeText()
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText()
	public name!: string;
}

// The composite foreign key target
@Entity("ofk_sites")
class OfkSiteEntity {
	@describeText()
	@PrimaryColumn({ length: 32, type: "varchar" })
	public regionCode!: string;

	@describeText()
	@PrimaryColumn({ length: 32, type: "varchar" })
	public siteCode!: string;
}

// Oracle has no ON DELETE RESTRICT: its default NO ACTION refuses the delete of a row still referenced with ORA-02292
@Check("CHK_ofk_items_quantity", '"quantity" > 0')
@Entity("ofk_items")
class OfkItemEntity {
	@describeText()
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText()
	public ownerId!: string;

	@describeRelation
	@JoinColumn({ name: "ownerId" })
	@ManyToOne(() => OfkOwnerEntity, { nullable: false })
	public owner?: Relation<OfkOwnerEntity>;

	@ApiPropertyDescribe({ description: "quantity", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 100, minimum: -100, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER })
	@Column({ type: "integer" })
	public quantity!: number;

	@Column({ length: 32, type: "varchar" })
	@describeText()
	public regionCode!: string;

	@Column({ length: 32, type: "varchar" })
	@describeText()
	public siteCode!: string;

	@describeRelation
	@JoinColumn([
		{ name: "regionCode", referencedColumnName: "regionCode" },
		{ name: "siteCode", referencedColumnName: "siteCode" },
	])
	@ManyToOne(() => OfkSiteEntity, { nullable: false })
	public site?: Relation<OfkSiteEntity>;
}

@Entity("ofk_stamps")
class OfkStampEntity {
	@describeText()
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	// The server sets it, so no body names it: a create that leaves it out fails NOT NULL (ORA-01400)
	@Column({ length: 32, nullable: false, type: "varchar" })
	@describeText({ [EApiRouteType.CREATE]: { [EApiDtoType.BODY]: { isEnabled: false } }, [EApiRouteType.PARTIAL_UPDATE]: { [EApiDtoType.BODY]: { isEnabled: false } }, [EApiRouteType.UPDATE]: { [EApiDtoType.BODY]: { isEnabled: false } } })
	public stamp!: string;
}

// A UNIQUE column, which a duplicate value fails with ORA-00001, a message that quotes the value on 23ai
@Entity("ofk_codes")
class OfkCodeEntity {
	@describeText()
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar", unique: true })
	@describeText()
	public code!: string;
}

const ENTITIES: Array<new () => unknown> = [OfkOwnerEntity, OfkSiteEntity, OfkItemEntity, OfkStampEntity, OfkCodeEntity];

@Injectable()
@ApiService({ entity: OfkOwnerEntity })
class OfkOwnerService extends ApiServiceBase<OfkOwnerEntity> {
	@InjectRepository(OfkOwnerEntity)
	public readonly repository!: Repository<OfkOwnerEntity>;
}

@Injectable()
@ApiService({ entity: OfkSiteEntity })
class OfkSiteService extends ApiServiceBase<OfkSiteEntity> {
	@InjectRepository(OfkSiteEntity)
	public readonly repository!: Repository<OfkSiteEntity>;
}

@Injectable()
@ApiService({ entity: OfkItemEntity })
class OfkItemService extends ApiServiceBase<OfkItemEntity> {
	@InjectRepository(OfkItemEntity)
	public readonly repository!: Repository<OfkItemEntity>;
}

@Injectable()
@ApiService({ entity: OfkStampEntity })
class OfkStampService extends ApiServiceBase<OfkStampEntity> {
	@InjectRepository(OfkStampEntity)
	public readonly repository!: Repository<OfkStampEntity>;
}

@Injectable()
@ApiService({ entity: OfkCodeEntity })
class OfkCodeService extends ApiServiceBase<OfkCodeEntity> {
	@InjectRepository(OfkCodeEntity)
	public readonly repository!: Repository<OfkCodeEntity>;
}

@ApiController<OfkCodeEntity>({ entity: OfkCodeEntity, name: "OfkCodes", path: "ofk-codes", routes: {} })
class OfkCodeController {
	public constructor(@Inject(OfkCodeService) public readonly service: OfkCodeService) {}
}

@ApiController<OfkStampEntity>({ entity: OfkStampEntity, name: "OfkStamps", path: "ofk-stamps", routes: {} })
class OfkStampController {
	public constructor(@Inject(OfkStampService) public readonly service: OfkStampService) {}
}

@ApiController<OfkOwnerEntity>({ entity: OfkOwnerEntity, name: "OfkOwners", path: "ofk-owners", routes: {} })
class OfkOwnerController {
	public constructor(@Inject(OfkOwnerService) public readonly service: OfkOwnerService) {}
}

@ApiController<OfkSiteEntity>({ entity: OfkSiteEntity, name: "OfkSites", path: "ofk-sites", routes: {} })
class OfkSiteController {
	public constructor(@Inject(OfkSiteService) public readonly service: OfkSiteService) {}
}

@ApiController<OfkItemEntity>({ entity: OfkItemEntity, name: "OfkItems", path: "ofk-items", routes: {} })
class OfkItemController {
	public constructor(@Inject(OfkItemService) public readonly service: OfkItemService) {}
}

interface IRefusalCase {
	body?: Record<string, unknown>;
	entityName: string;
	method: "DELETE" | "PATCH" | "POST" | "PUT";
	name: string;
	path: string;
	// The body property the refusal names: Oracle names the constraint, which resolves to one single-column foreign key of the route entity
	property?: string;
	status: HttpStatus.BAD_REQUEST | HttpStatus.CONFLICT;
}

// A full body names each required relation, and its own columns name the same row
const itemBody = (ownerId: string, regionCode: string, siteCode: string): Record<string, unknown> => ({ owner: ownerId, ownerId, quantity: 1, regionCode, site: { regionCode, siteCode }, siteCode });

const CASES: ReadonlyArray<IRefusalCase> = [
	{ entityName: "OfkOwnerEntity", method: "DELETE", name: "DELETE of a row an item still references (ORA-02292)", path: `/ofk-owners/${OWNER}`, status: HttpStatus.CONFLICT },
	{ entityName: "OfkSiteEntity", method: "DELETE", name: "DELETE of a row a composite foreign key still references (ORA-02292)", path: "/ofk-sites/r1/s1", status: HttpStatus.CONFLICT },
	{ body: { ...itemBody(OWNER_MISSING, "r1", "s1"), id: "item-new" }, entityName: "OfkItemEntity", method: "POST", name: "POST naming a missing row (ORA-02291)", path: "/ofk-items", property: "ownerId", status: HttpStatus.BAD_REQUEST },
	{ body: itemBody(OWNER_MISSING, "r1", "s1"), entityName: "OfkItemEntity", method: "PUT", name: "PUT naming a missing row (ORA-02291)", path: `/ofk-items/${ITEM}`, property: "ownerId", status: HttpStatus.BAD_REQUEST },
	{ body: { ownerId: OWNER_MISSING }, entityName: "OfkItemEntity", method: "PATCH", name: "PATCH naming a missing row (ORA-02291)", path: `/ofk-items/${ITEM}`, property: "ownerId", status: HttpStatus.BAD_REQUEST },
	{ body: { owner: OWNER_MISSING }, entityName: "OfkItemEntity", method: "PATCH", name: "PATCH naming a missing row through the relation alone", path: `/ofk-items/${ITEM}`, property: "owner", status: HttpStatus.BAD_REQUEST },
	{ body: { ...itemBody(OWNER, "r9", "s9"), id: "item-new" }, entityName: "OfkItemEntity", method: "POST", name: "POST naming a missing row through a composite foreign key", path: "/ofk-items", status: HttpStatus.BAD_REQUEST },
	{ body: { regionCode: "r9", siteCode: "s9" }, entityName: "OfkItemEntity", method: "PATCH", name: "PATCH naming a missing row through a composite foreign key", path: `/ofk-items/${ITEM}`, status: HttpStatus.BAD_REQUEST },
];

interface IFailureCase {
	body: Record<string, unknown>;
	code: string;
	method: "PATCH" | "POST";
	name: string;
	path: string;
}

// Failures of other constraints stay the 500 of the function, as on PostgreSQL
const FAILURE_CASES: ReadonlyArray<IFailureCase> = [
	{ body: { ...itemBody(OWNER, "r1", "s1"), id: "item-new", quantity: -1 }, code: "OFKITEMENTITY_CREATING_ERROR", method: "POST", name: "a create that fails CHECK (ORA-02290)", path: "/ofk-items" },
	{ body: { quantity: -1 }, code: "OFKITEMENTITY_UPDATING_ERROR", method: "PATCH", name: "an update that fails CHECK (ORA-02290)", path: `/ofk-items/${ITEM}` },
	{ body: { id: "stamp-new" }, code: "OFKSTAMPENTITY_CREATING_ERROR", method: "POST", name: "a create that fails NOT NULL (ORA-01400)", path: "/ofk-stamps" },
];

// Driver text the body must not carry: table and constraint names, column names, every key value the cases use and the Oracle codes
const LEAK_PATTERN: RegExp = /ofk_|FK_|CHK_|ORA-|ownerId|regionCode|siteCode|stamp|owner-|item-|r1|s1|r9|s9|integrity constraint|parent key|child record/u;

// Key values the cases send or store, which the log must not quote
interface IDuplicateCase {
	body: Record<string, unknown>;
	method: "PATCH" | "POST" | "PUT";
	name: string;
	path: string;
}

// Each case names the code another row keeps
const DUPLICATE_CASES: ReadonlyArray<IDuplicateCase> = [
	{ body: { code: "alpha", id: "code-new" }, method: "POST", name: "POST of a value another row keeps (ORA-00001)", path: "/ofk-codes" },
	{ body: { code: "alpha" }, method: "PUT", name: "PUT of a value another row keeps (ORA-00001)", path: "/ofk-codes/code-2" },
	{ body: { code: "alpha" }, method: "PATCH", name: "PATCH of a value another row keeps (ORA-00001)", path: "/ofk-codes/code-2" },
];

// Driver text a duplicate key body must not carry: the value, the keys, the constraint, the table and the Oracle codes
const DUPLICATE_LEAK_PATTERN: RegExp = /alpha|code-|UQ_|ofk_|ORA-|unique constraint|already exists|column values/u;

const LOG_VALUE_PATTERN: RegExp = /owner-|item-|"r1|"s1|r9|s9|"detail"|"value"|ORA-/u;

const oracle: IStartedOracle | undefined = await startOracleContainer();

describe.skipIf(!oracle)("foreign key refusals of generated routes on Oracle Database 23ai Free (E2E)", () => {
	let app: INestApplication | undefined;
	let baseUrl: string;

	const readStored = async (): Promise<unknown> => {
		const { manager } = app!.get(OfkOwnerService).repository;

		return {
			items: await manager.find(OfkItemEntity, { order: { id: "ASC" } }),
			owners: await manager.find(OfkOwnerEntity, { order: { id: "ASC" } }),
			sites: await manager.find(OfkSiteEntity, { order: { regionCode: "ASC", siteCode: "ASC" } }),
			stamps: await manager.find(OfkStampEntity, { order: { id: "ASC" } }),
			codes: await manager.find(OfkCodeEntity, { order: { id: "ASC" } }),
		};
	};

	const STORED: unknown = {
		items: [{ id: ITEM, ownerId: OWNER, quantity: 1, regionCode: "r1", siteCode: "s1" }],
		owners: [{ id: OWNER, name: "owner" }],
		sites: [{ regionCode: "r1", siteCode: "s1" }],
		stamps: [],
		codes: [
			{ code: "alpha", id: "code-1" },
			{ code: "beta", id: "code-2" },
		],
	};

	beforeAll(async () => {
		const moduleReference = await Test.createTestingModule({
			controllers: [OfkOwnerController, OfkSiteController, OfkItemController, OfkStampController, OfkCodeController],
			imports: [TypeOrmModule.forRoot(oracleConnection(oracle!, ENTITIES)), TypeOrmModule.forFeature(ENTITIES), ApiAuthorizationModule.forRoot({}), ApiSubscriberModule],
			providers: [OfkOwnerService, OfkSiteService, OfkItemService, OfkStampService, OfkCodeService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		app.useGlobalPipes(new ValidationPipe({ transform: true }));
		await app.listen(0, "127.0.0.1");
		baseUrl = (await app.getUrl()).replace("[::1]", "127.0.0.1");

		const { manager } = app.get(OfkOwnerService).repository;
		await manager.save(OfkOwnerEntity, { id: OWNER, name: "owner" });
		await manager.save(OfkSiteEntity, { regionCode: "r1", siteCode: "s1" });
		await manager.save(OfkItemEntity, { id: ITEM, ownerId: OWNER, quantity: 1, regionCode: "r1", siteCode: "s1" });
		await manager.save(OfkCodeEntity, [
			{ code: "alpha", id: "code-1" },
			{ code: "beta", id: "code-2" },
		]);
	}, 120_000);

	afterAll(async () => {
		await app?.close();
		await stopOracleContainer(oracle);
	}, ORACLE_TEARDOWN_TIMEOUT);

	beforeEach(() => {
		if (vi.isMockFunction(LoggerUtility.prototype.verbose)) {
			vi.mocked(LoggerUtility.prototype.verbose).mockClear();
		} else {
			vi.spyOn(LoggerUtility.prototype, "verbose").mockImplementation(() => undefined);
		}
	});

	it.each(CASES.map((refusalCase: IRefusalCase): [string, IRefusalCase] => [refusalCase.name, refusalCase]))("%s answers the code-only body PostgreSQL answers and logs only the constraint", async (_name: string, refusalCase: IRefusalCase) => {
		const response: Response = await fetch(`${baseUrl}${refusalCase.path}`, { ...(refusalCase.body === undefined ? {} : { body: JSON.stringify(refusalCase.body), headers: { "content-type": "application/json" } }), method: refusalCase.method });
		const text: string = await response.text();
		const isConflict: boolean = refusalCase.status === HttpStatus.CONFLICT;

		expect(response.status, text).toBe(refusalCase.status);
		expect(JSON.parse(text)).toEqual({ details: { ...(refusalCase.property === undefined ? {} : { property: refusalCase.property }), type: "FOREIGN_KEY_VIOLATION" }, error: isConflict ? "Conflict" : "Bad Request", message: `${refusalCase.entityName.toUpperCase()}_${isConflict ? "REFERENCED" : "REFERENCE_NOT_VALID"}`, statusCode: refusalCase.status });
		expect(text.replace(`"property":"${refusalCase.property ?? ""}"`, "")).not.toMatch(LEAK_PATTERN);

		const logged: Array<string> = vi
			.mocked(LoggerUtility.prototype.verbose)
			.mock.calls.map((call: Array<unknown>): unknown => call[0])
			.filter((line: unknown): line is string => typeof line === "string" && line.startsWith("Foreign key violation"));

		expect(logged).toHaveLength(1);
		expect(logged[0]).toContain(`Foreign key violation (${isConflict ? "still referenced" : "reference not valid"}) for entity ${refusalCase.entityName}: `);
		// Oracle names the constraint alone, after its owner, which the log leaves out
		expect(logged[0]).toMatch(/errorType=QueryFailedError details=\{"constraint":"FK_[0-9a-f]+"\}$/u);
		expect(logged[0]).not.toMatch(LOG_VALUE_PATTERN);
		expect(await readStored()).toEqual(STORED);
	});

	it.each(FAILURE_CASES.map((failureCase: IFailureCase): [string, IFailureCase] => [failureCase.name, failureCase]))("answers %s as PostgreSQL does, and writes nothing", async (_name: string, failureCase: IFailureCase) => {
		const response: Response = await fetch(`${baseUrl}${failureCase.path}`, { body: JSON.stringify(failureCase.body), headers: { "content-type": "application/json" }, method: failureCase.method });
		const text: string = await response.text();
		const body: Record<string, unknown> = JSON.parse(text) as Record<string, unknown>;

		expect(response.status, text).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
		// The error the function wrapped carries the Oracle code of the constraint, which is no foreign key
		expect(vi.mocked(LoggerUtility.prototype.verbose).mock.calls.some((call: Array<unknown>): boolean => typeof call[0] === "string" && call[0].startsWith("Foreign key violation"))).toBe(false);
		expect(body.message, text).toBe(failureCase.code);
		expect(text).not.toMatch(LEAK_PATTERN);
		expect(await readStored()).toEqual(STORED);
	});
	it.each(DUPLICATE_CASES.map((duplicateCase: IDuplicateCase): [string, IDuplicateCase] => [duplicateCase.name, duplicateCase]))("answers %s with the duplicate key body PostgreSQL answers, and writes nothing", async (_name: string, duplicateCase: IDuplicateCase) => {
		const response: Response = await fetch(`${baseUrl}${duplicateCase.path}`, { body: JSON.stringify(duplicateCase.body), headers: { "content-type": "application/json" }, method: duplicateCase.method });
		const text: string = await response.text();

		expect(response.status, text).toBe(HttpStatus.CONFLICT);
		expect(JSON.parse(text)).toEqual({ details: { type: "UNIQUE_VIOLATION" }, error: "Conflict", message: "OFKCODEENTITY_DUPLICATE_KEY", statusCode: HttpStatus.CONFLICT });
		expect(text).not.toMatch(DUPLICATE_LEAK_PATTERN);
		expect(vi.mocked(LoggerUtility.prototype.verbose).mock.calls.some((call: Array<unknown>): boolean => typeof call[0] === "string" && call[0].includes("alpha"))).toBe(false);
		expect(await readStored()).toEqual(STORED);
	});
});
