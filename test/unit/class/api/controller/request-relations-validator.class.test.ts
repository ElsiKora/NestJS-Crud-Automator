import "reflect-metadata";

import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerPropertiesRouteBaseRelationsRequest } from "@interface/decorator/api";

import { ApiServiceBase } from "@class/api";
import { ApiControllerGeneratedDisabledFunction } from "@class/api/controller/generated/disabled-function.class";
import { ApiControllerRequestRelationsValidator } from "@class/api/controller/request-relations-validator.class";
import { EApiControllerRelationReferenceShape, EApiFunctionType, EApiRouteType } from "@enum/decorator/api";
import { Column, DataSource, Entity, ManyToOne, PrimaryGeneratedColumn, Repository } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { InverseSideParentEntity } from "../../../utility/database/typeorm/is/fixture/inverse-side-relation.entity";

const OWNER: string = "Route";
const SCALAR_REFERENCE = { shape: EApiControllerRelationReferenceShape.SCALAR };

@Entity("validator_profiles")
class ValidatorProfileEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;
}

class ValidatorEmbedded {
	@Column({ nullable: true, type: "varchar" })
	public note!: string;

	@ManyToOne(() => ValidatorProfileEntity, { nullable: true })
	public profile!: ValidatorProfileEntity;
}

@Entity("validator_owners")
class ValidatorOwnerEntity {
	@Column(() => ValidatorEmbedded)
	public embedded!: ValidatorEmbedded;

	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ManyToOne(() => ValidatorProfileEntity, { nullable: true })
	public profile!: ValidatorProfileEntity;
}

@Entity("validator_items")
class ValidatorItemEntity {
	@PrimaryGeneratedColumn("uuid")
	public id!: string;

	@ManyToOne(() => ValidatorOwnerEntity, { nullable: true })
	public owner!: ValidatorOwnerEntity;
}

class ValidatorOwnerService extends ApiServiceBase<ValidatorOwnerEntity> {
	public constructor(public readonly repository: Repository<ValidatorOwnerEntity> | undefined) {
		super();
	}
}

function config(load: Record<string, unknown>, reference: unknown = SCALAR_REFERENCE): IApiControllerPropertiesRouteBaseRelationsRequest<IApiBaseEntity> {
	return { load, reference } as never;
}

function assertStatic(relationConfig: IApiControllerPropertiesRouteBaseRelationsRequest<IApiBaseEntity> | undefined): void {
	ApiControllerRequestRelationsValidator.assertStatic(ValidatorItemEntity as never, OWNER, relationConfig);
}

describe("ApiControllerRequestRelationsValidator", () => {
	describe("assertStatic on a CREATE route", () => {
		const assertRoute = (include: Record<string, unknown>, routeType: EApiRouteType | undefined): void => {
			ApiControllerRequestRelationsValidator.assertStatic(InverseSideParentEntity as never, OWNER, config({ include }), undefined, routeType);
		};

		const assertCreate = (include: Record<string, unknown>): void => {
			assertRoute(include, EApiRouteType.CREATE);
		};

		it.each([
			["a OneToMany", "children"],
			["the inverse side of a OneToOne", "profile"],
		])("refuses %s, because binding an existing row would update it", (_name: string, relationKey: string) => {
			expect(() => assertCreate({ [relationKey]: true })).toThrow(`Route relations.request key "${relationKey}" references existing rows whose foreign key lives in the related row, a OneToMany or the inverse side of a OneToOne, so binding one would update that row, and a create only inserts. Remove "${relationKey}" from the include, and bind existing rows through the UPDATE of the related row, setting its reference to InverseSideParentEntity.`);
			expect(() => assertCreate({ [relationKey]: { tags: true } })).toThrow(`Route relations.request key "${relationKey}" references existing rows`);
		});

		it("accepts the relations a create can bind, and a disabled include", () => {
			expect(() => assertCreate({ children: false, owned: true, owner: true, profile: false, tags: true })).not.toThrow();
		});

		it.each([EApiRouteType.PARTIAL_UPDATE, EApiRouteType.UPDATE, undefined])("leaves a OneToMany include to the %s route", (routeType: EApiRouteType | undefined) => {
			expect(() => assertRoute({ children: true, profile: true }, routeType)).not.toThrow();
		});
	});

	describe("assertStatic", () => {
		it("accepts a missing configuration, a configuration without load, and a valid one", () => {
			expect(() => assertStatic(undefined)).not.toThrow();
			expect(() => assertStatic({ reference: SCALAR_REFERENCE })).not.toThrow();
			expect(() => assertStatic(config({ include: { owner: { profile: true } }, locks: { owner: { mode: "pessimistic_read" } }, relationLoadStrategy: "query" }))).not.toThrow();
			expect(() => assertStatic(config({ include: {} }))).not.toThrow();
		});

		it("rejects a malformed reference", () => {
			expect(() => assertStatic(config({ include: {} }, null))).toThrow("Route relations.request.reference is required");
			expect(() => assertStatic(config({ include: {} }, { shape: "OTHER" }))).toThrow("Route relations.request.reference.shape must be OBJECT or SCALAR");
			expect(() => assertStatic(config({ include: {} }, { key: "", shape: EApiControllerRelationReferenceShape.OBJECT }))).toThrow("Route relations.request.reference.key must not be empty");
		});

		it("rejects a malformed include or locks map", () => {
			for (const include of [undefined, null, [], true]) {
				expect(() => assertStatic(config({ include }))).toThrow("Route relations.request.load.include must be an object");
			}

			for (const locks of [null, [], "owner"]) {
				expect(() => assertStatic(config({ include: { owner: true }, locks }))).toThrow("Route relations.request.load.locks must be an object");
			}
		});

		it("rejects a malformed include value and an empty service override", () => {
			for (const includeValue of [null, 1, "owner", []]) {
				expect(() => assertStatic(config({ include: { owner: includeValue } }))).toThrow('Route relations.request key "owner" must include true, false or an object of nested relations');
			}

			expect(() => assertStatic(config({ include: { owner: true }, services: { owner: "" } }))).toThrow('Route relations.request key "owner" must not override its service with an empty name');
			expect(() => assertStatic(config({ include: { owner: false }, services: { owner: "" } }))).not.toThrow();
		});

		it("rejects locks that request time would reject", () => {
			expect(() => assertStatic(config({ include: { owner: false }, locks: { owner: { mode: "pessimistic_read" } } }))).toThrow('Route relations.request lock "owner" requires a matching enabled include');
			expect(() => assertStatic(config({ include: { owner: true }, locks: { owner: null } }))).toThrow('Route relations.request lock "owner" must be an object');
			expect(() => assertStatic(config({ include: { owner: true }, locks: { owner: { mode: "optimistic" } } }))).toThrow('Route relations.request lock "owner" mode must be pessimistic_read or pessimistic_write');
			expect(() => assertStatic(config({ include: { owner: { profile: true } }, locks: { owner: { mode: "pessimistic_read" } } }))).toThrow('Route relations.request lock "owner" with nested relations requires relationLoadStrategy query');
		});
	});

	describe("assertLoaded", () => {
		let dataSource: DataSource;
		let service: ValidatorOwnerService;

		beforeAll(async () => {
			dataSource = new DataSource({ database: ":memory:", entities: [ValidatorItemEntity, ValidatorOwnerEntity, ValidatorProfileEntity], synchronize: true, type: "better-sqlite3" });
			await dataSource.initialize();
			service = new ValidatorOwnerService(dataSource.getRepository(ValidatorOwnerEntity));
		});

		afterAll(async () => {
			await dataSource.destroy();
		});

		it("accepts nested relations, embedded relations and false values of real relations", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: service }, OWNER, config({ include: { owner: { embedded: { profile: true }, profile: false } } }))).not.toThrow();
		});

		it("rejects a nested key that is not a relation, like TypeORM even when it is false", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: service }, OWNER, config({ include: { owner: { bogus: true } } }))).toThrow(`Route relations.request key "owner.bogus" is not a relation on ${ValidatorOwnerEntity.name}`);
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: service }, OWNER, config({ include: { owner: { bogus: false } } }))).toThrow('"owner.bogus"');
		});

		it("walks nested relations and embedded properties", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: service }, OWNER, config({ include: { owner: { profile: { bogus: true } } } }))).toThrow(`Route relations.request key "owner.profile.bogus" is not a relation on ${ValidatorProfileEntity.name}`);
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: service }, OWNER, config({ include: { owner: { embedded: { bogus: true } } } }))).toThrow('Route relations.request key "owner.embedded.bogus"');
		});

		it("uses the overridden service name and skips a disabled include", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ userService: service }, OWNER, config({ include: { owner: true }, services: { owner: "userService" } }))).not.toThrow();
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({}, OWNER, config({ include: { owner: false } }))).not.toThrow();
		});

		it("rejects a missing service and one that is not an ApiServiceBase", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({}, OWNER, config({ include: { owner: true } }))).toThrow('Route relations.request key "owner" needs the service ownerService on the controller');
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: {} }, OWNER, config({ include: { owner: true } }))).toThrow('Route relations.request key "owner" needs ownerService to be an instance of ApiServiceBase');
		});

		it("rejects a service whose GET function @ApiService disables, and accepts one that disables only its writes", () => {
			const readless: ValidatorOwnerService = new ValidatorOwnerService(undefined);
			const readOnly: ValidatorOwnerService = new ValidatorOwnerService(undefined);

			ApiControllerGeneratedDisabledFunction.define(readless, EApiFunctionType.GET);
			ApiControllerGeneratedDisabledFunction.define(readOnly, EApiFunctionType.CREATE);

			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: readless }, OWNER, config({ include: { owner: true } }))).toThrow('Route relations.request key "owner" reads the related row through the GET function of ownerService (service "ValidatorOwnerService"), but @ApiService disables that function with functions.get.generation.isEnabled: false. Enable the function, or leave "owner" out of relations.request.load.include.');
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: readOnly }, OWNER, config({ include: { owner: true } }))).not.toThrow();
		});

		it("leaves nested keys to request time for a service without a repository", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertLoaded({ ownerService: new ValidatorOwnerService(undefined) }, OWNER, config({ include: { owner: { bogus: true } } }))).not.toThrow();
		});
	});

	describe("register", () => {
		it("adds one bootstrap hook per class, runs every check and then the controller hook", async () => {
			const calls: Array<string> = [];

			class Controller {
				public onApplicationBootstrap(): void {
					calls.push("controller");
				}
			}

			const register = (owner: string, include: Record<string, unknown>): void => {
				ApiControllerRequestRelationsValidator.register(Controller.prototype, ValidatorItemEntity as never, owner, config({ include }));
			};

			register("First", { owner: true });
			const hook: unknown = Controller.prototype.onApplicationBootstrap;
			register("Second", { owner: false });

			expect(Controller.prototype.onApplicationBootstrap).toBe(hook);
			await expect(new Controller().onApplicationBootstrap()).rejects.toThrow('First relations.request key "owner" needs the service ownerService');
			expect(calls).toEqual([]);

			Object.assign(Controller.prototype, { ownerService: new ValidatorOwnerService(undefined) });
			await new Controller().onApplicationBootstrap();
			expect(calls).toEqual(["controller"]);
		});

		it("adds no hook without request relations", () => {
			class Controller {}

			ApiControllerRequestRelationsValidator.register(Controller.prototype, ValidatorItemEntity as never, OWNER, undefined);

			expect("onApplicationBootstrap" in Controller.prototype).toBe(false);
		});

		it("rejects a static problem at once", () => {
			class Controller {}

			expect(() => ApiControllerRequestRelationsValidator.register(Controller.prototype, ValidatorItemEntity as never, OWNER, config({ include: { missing: true } }))).toThrow('Route relations.request key "missing" is not a relation');
		});
	});

	describe("registerResponse and assertResponseLoaded", () => {
		const RESPONSE_MESSAGE: string = 'Route relations.response.load.include reloads each response row with its relations through the GET function of the controller service (service "ValidatorOwnerService"), but @ApiService disables that function with functions.get.generation.isEnabled: false. Enable the function, or leave relations.response.load.include out.';

		it("rejects a controller service whose GET function @ApiService disables, and accepts one that disables only its writes or has no service", () => {
			const readless: ValidatorOwnerService = new ValidatorOwnerService(undefined);
			const readOnly: ValidatorOwnerService = new ValidatorOwnerService(undefined);

			ApiControllerGeneratedDisabledFunction.define(readless, EApiFunctionType.GET);
			ApiControllerGeneratedDisabledFunction.define(readOnly, EApiFunctionType.CREATE);

			expect(() => ApiControllerRequestRelationsValidator.assertResponseLoaded({ service: readless }, OWNER, undefined, true)).toThrow(RESPONSE_MESSAGE);
			expect(() => ApiControllerRequestRelationsValidator.assertResponseLoaded({ service: readOnly }, OWNER, undefined, true)).not.toThrow();
			expect(() => ApiControllerRequestRelationsValidator.assertResponseLoaded({}, OWNER, undefined, true)).not.toThrow();
			expect(() => ApiControllerRequestRelationsValidator.assertResponseLoaded(undefined, OWNER, undefined, true)).not.toThrow();
		});

		it("runs the response check from the one bootstrap hook it shares with the request checks", async () => {
			const calls: Array<string> = [];

			class Controller {
				public service?: ValidatorOwnerService;

				public onApplicationBootstrap(): void {
					calls.push("controller");
				}
			}

			ApiControllerRequestRelationsValidator.registerResponse(Controller.prototype, OWNER, { load: { include: { owner: true } } } as never, true);
			const hook: unknown = Controller.prototype.onApplicationBootstrap;
			ApiControllerRequestRelationsValidator.register(Controller.prototype, ValidatorItemEntity as never, OWNER, config({ include: { owner: false } }));

			const readless: Controller = new Controller();
			readless.service = new ValidatorOwnerService(undefined);
			ApiControllerGeneratedDisabledFunction.define(readless.service, EApiFunctionType.GET);

			expect(Controller.prototype.onApplicationBootstrap).toBe(hook);
			await expect(readless.onApplicationBootstrap()).rejects.toThrow(RESPONSE_MESSAGE);
			expect(calls).toEqual([]);

			const readable: Controller = new Controller();
			readable.service = new ValidatorOwnerService(undefined);
			await readable.onApplicationBootstrap();
			expect(calls).toEqual(["controller"]);
		});

		it("leaves the GET function of the controller service to the generated route checks on a generated route", () => {
			const readless: ValidatorOwnerService = new ValidatorOwnerService(undefined);

			ApiControllerGeneratedDisabledFunction.define(readless, EApiFunctionType.GET);

			expect(() => ApiControllerRequestRelationsValidator.assertResponseLoaded({ service: readless }, OWNER, { load: { include: { owner: true } } } as never, false)).not.toThrow();
		});

		it.each([undefined, { load: { include: {} } }, { load: {} }])("adds no hook without a response include: %j", (relationConfig: unknown) => {
			class Controller {}

			ApiControllerRequestRelationsValidator.registerResponse(Controller.prototype, OWNER, relationConfig as never, true);

			expect("onApplicationBootstrap" in Controller.prototype).toBe(false);
		});
	});
	describe("assertResponseKeys", () => {
		let dataSource: DataSource;
		let itemService: ValidatorOwnerService;
		let ownerService: ValidatorOwnerService;

		beforeAll(async () => {
			dataSource = new DataSource({ database: ":memory:", entities: [ValidatorItemEntity, ValidatorOwnerEntity, ValidatorProfileEntity], synchronize: true, type: "better-sqlite3" });
			await dataSource.initialize();
			itemService = new ValidatorOwnerService(dataSource.getRepository(ValidatorItemEntity) as never);
			ownerService = new ValidatorOwnerService(dataSource.getRepository(ValidatorOwnerEntity));
		});

		afterAll(async () => {
			await dataSource.destroy();
		});

		const response = (include: Record<string, unknown>): never => ({ load: { include }, reference: SCALAR_REFERENCE }) as never;

		it("accepts top-level relations set to true, false or {}, nested relations and embedded relations", () => {
			for (const include of [{ owner: true }, { owner: false }, { owner: {} }, { owner: { profile: true } }, { owner: { embedded: { profile: {} }, profile: false } }]) {
				expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response(include))).not.toThrow();
			}

			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(ownerService.repository, OWNER, response({ embedded: { profile: true } }))).not.toThrow();
		});

		it("rejects a nested key that is a column, not a relation, with the request check's message", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response({ owner: { id: true } }))).toThrow(`Route relations.response key "owner.id" is not a relation on ${ValidatorOwnerEntity.name}. A nested include key names a relation or embedded property of ${ValidatorOwnerEntity.name}, as TypeORM reads find relations: remove "id", and set "owner" to true or {} to load it without nested relations.`);
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response({ owner: { bogus: false } }))).toThrow('Route relations.response key "owner.bogus" is not a relation');
		});

		it("walks nested relations and embedded properties, top-level embedded properties included", () => {
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response({ owner: { profile: { id: true } } }))).toThrow(`Route relations.response key "owner.profile.id" is not a relation on ${ValidatorProfileEntity.name}`);
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response({ owner: { embedded: { note: true } } }))).toThrow('Route relations.response key "owner.embedded.note" is not a relation');
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(ownerService.repository, OWNER, response({ embedded: { note: true } }))).toThrow(`Route relations.response key "embedded.note" is not a relation on ${ValidatorOwnerEntity.name}`);
		});

		it("walks again for another include and stays quiet for one it already walked", () => {
			const include: Record<string, unknown> = { owner: { profile: true } };

			ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response(include));
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response(include))).not.toThrow();
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(itemService.repository, OWNER, response({ owner: { id: true } }))).toThrow('"owner.id"');
		});

		it("leaves the walk to the first request without a repository or before its data source starts", () => {
			const pending: DataSource = new DataSource({ database: ":memory:", entities: [ValidatorItemEntity, ValidatorOwnerEntity, ValidatorProfileEntity], type: "better-sqlite3" });

			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(undefined, OWNER, response({ owner: { id: true } }))).not.toThrow();
			expect(() => ApiControllerRequestRelationsValidator.assertResponseKeys(pending.getRepository(ValidatorItemEntity), OWNER, response({ owner: { id: true } }))).not.toThrow();
		});

		it("rejects from the bootstrap hook registerResponse adds, on generated and custom routes", async () => {
			for (const isCustomRoute of [false, true]) {
				class Controller {
					public service?: ValidatorOwnerService;
				}

				ApiControllerRequestRelationsValidator.registerResponse(Controller.prototype, OWNER, response({ owner: { id: true } }), isCustomRoute);

				const controller: Controller = new Controller();
				controller.service = itemService;
				await expect((controller as unknown as { onApplicationBootstrap: () => Promise<void> }).onApplicationBootstrap()).rejects.toThrow('Route relations.response key "owner.id" is not a relation');
			}
		});
	});
});
