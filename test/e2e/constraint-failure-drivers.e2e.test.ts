import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import type { TypeOrmModuleOptions } from "@nestjs/typeorm";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Repository } from "typeorm";

import { HttpStatus, Inject, Injectable, ValidationPipe } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { InjectRepository, TypeOrmModule } from "@nestjs/typeorm";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Check, Column, Entity, PrimaryColumn } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiAuthorizationModule, ApiController, ApiPropertyDescribe, ApiService, ApiServiceBase, ApiSubscriberModule, EApiDtoType, EApiPropertyDescribeType, EApiPropertyNumberType, EApiPropertyStringType, EApiRouteType, LoggerUtility } from "../../src/index";

type TDatabase = "postgres" | "sqlite";

const describeText = (properties?: object): PropertyDecorator => ApiPropertyDescribe({ description: "text", exampleValue: "value", format: EApiPropertyStringType.STRING, maxLength: 32, minLength: 1, pattern: "/^.+$/", properties, type: EApiPropertyDescribeType.STRING });

// A row whose CHECK and NOT NULL constraints a valid body can still fail, next to a UNIQUE column
@Check("CHK_constraint_rows_quantity", '"quantity" > 0')
@Entity("constraint_rows")
class ConstraintRowEntity {
	@describeText()
	@PrimaryColumn({ length: 32, type: "varchar" })
	public id!: string;

	@Column({ length: 32, type: "varchar", unique: true })
	@describeText()
	public name!: string;

	@ApiPropertyDescribe({ description: "quantity", exampleValue: 1, format: EApiPropertyNumberType.INTEGER, maximum: 100, minimum: -100, multipleOf: 1, type: EApiPropertyDescribeType.NUMBER })
	@Column({ type: "integer" })
	public quantity!: number;

	// The server sets it, so no body names it: a create that leaves it out fails NOT NULL
	@Column({ length: 32, nullable: false, type: "varchar" })
	@describeText({ [EApiRouteType.CREATE]: { [EApiDtoType.BODY]: { isEnabled: false } }, [EApiRouteType.PARTIAL_UPDATE]: { [EApiDtoType.BODY]: { isEnabled: false } }, [EApiRouteType.UPDATE]: { [EApiDtoType.BODY]: { isEnabled: false } } })
	public stamp!: string;
}

@Injectable()
@ApiService({ entity: ConstraintRowEntity })
class ConstraintRowService extends ApiServiceBase<ConstraintRowEntity> {
	@InjectRepository(ConstraintRowEntity)
	public readonly repository!: Repository<ConstraintRowEntity>;
}

@ApiController<ConstraintRowEntity>({ entity: ConstraintRowEntity, name: "ConstraintRows", path: "constraint-rows", routes: {} })
class ConstraintRowController {
	public constructor(@Inject(ConstraintRowService) public readonly service: ConstraintRowService) {}
}

interface IFailureCase {
	body: Record<string, unknown>;
	code: string;
	method: "PATCH" | "POST";
	name: string;
	path: string;
	status: HttpStatus;
}

const CASES: ReadonlyArray<IFailureCase> = [
	{ body: { id: "row-new", name: "fresh", quantity: 1 }, code: "CONSTRAINTROWENTITY_CREATING_ERROR", method: "POST", name: "a create that fails NOT NULL", path: "/constraint-rows", status: HttpStatus.INTERNAL_SERVER_ERROR },
	{ body: { id: "row-new", name: "fresh", quantity: -1 }, code: "CONSTRAINTROWENTITY_CREATING_ERROR", method: "POST", name: "a create that fails CHECK", path: "/constraint-rows", status: HttpStatus.INTERNAL_SERVER_ERROR },
	{ body: { quantity: -1 }, code: "CONSTRAINTROWENTITY_UPDATING_ERROR", method: "PATCH", name: "an update that fails CHECK", path: "/constraint-rows/row-1", status: HttpStatus.INTERNAL_SERVER_ERROR },
	{ body: { name: "taken" }, code: "CONSTRAINTROWENTITY_DUPLICATE_KEY", method: "PATCH", name: "an update that fails UNIQUE", path: "/constraint-rows/row-1", status: HttpStatus.CONFLICT },
];

describe.each<{ database: TDatabase; databaseName: string }>([
	{ database: "postgres", databaseName: "PostgreSQL 17" },
	{ database: "sqlite", databaseName: "SQLite" },
])("constraint failures of generated routes on $databaseName (E2E)", ({ database }: { database: TDatabase; databaseName: string }) => {
	let postgresContainer: StartedPostgreSqlContainer | undefined;
	let app: INestApplication | undefined;
	let baseUrl: string;

	const connection = (): TypeOrmModuleOptions => (postgresContainer ? { dropSchema: true, entities: [ConstraintRowEntity], synchronize: true, type: "postgres", url: postgresContainer.getConnectionUri() } : { database: ":memory:", dropSchema: true, entities: [ConstraintRowEntity], synchronize: true, type: "better-sqlite3" });

	const readStored = async (): Promise<unknown> => await app!.get(ConstraintRowService).repository.find({ order: { id: "ASC" } });

	const STORED: unknown = [
		{ id: "row-1", name: "first", quantity: 1, stamp: "server" },
		{ id: "row-2", name: "taken", quantity: 2, stamp: "server" },
	];

	beforeAll(async () => {
		if (database === "postgres") {
			postgresContainer = await new PostgreSqlContainer("postgres:17-alpine").start();
		}

		const moduleReference = await Test.createTestingModule({
			controllers: [ConstraintRowController],
			imports: [TypeOrmModule.forRoot(connection()), TypeOrmModule.forFeature([ConstraintRowEntity]), ApiAuthorizationModule.forRoot({}), ApiSubscriberModule],
			providers: [ConstraintRowService],
		}).compile();

		app = moduleReference.createNestApplication(new FastifyAdapter(), { logger: false });
		app.useGlobalPipes(new ValidationPipe({ transform: true }));
		await app.listen(0, "127.0.0.1");
		baseUrl = (await app.getUrl()).replace("[::1]", "127.0.0.1");

		await app.get(ConstraintRowService).repository.save([
			{ id: "row-1", name: "first", quantity: 1, stamp: "server" },
			{ id: "row-2", name: "taken", quantity: 2, stamp: "server" },
		]);
	}, 300_000);

	afterAll(async () => {
		await app?.close();
		await postgresContainer?.stop();
	});

	beforeEach(() => {
		vi.spyOn(LoggerUtility.prototype, "verbose").mockImplementation(() => undefined);
	});

	it.each(CASES.map((failureCase: IFailureCase): [string, IFailureCase] => [failureCase.name, failureCase]))("answers %s as PostgreSQL does, and writes nothing", async (_name: string, failureCase: IFailureCase) => {
		const response: Response = await fetch(`${baseUrl}${failureCase.path}`, { body: JSON.stringify(failureCase.body), headers: { "content-type": "application/json" }, method: failureCase.method });
		const text: string = await response.text();
		const body: Record<string, unknown> = JSON.parse(text) as Record<string, unknown>;

		expect(response.status, text).toBe(failureCase.status);
		expect(body.message, text).toBe(failureCase.code);
		expect(text).not.toMatch(/constraint_rows|CHK_|quantity|stamp|NOT NULL|CHECK constraint|UNIQUE constraint/u);
		expect(await readStored()).toEqual(STORED);
	});
});
