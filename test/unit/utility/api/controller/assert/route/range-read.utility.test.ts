import type { IApiControllerPathPlan } from "@interface/class/api/controller/path";
import type { DataSourceOptions } from "typeorm";

import { KeyPageSoleEagerEntryEntity, KeyPageSoleEntryEntity, KeyPageSoleOwnerEntity } from "@test/unit/class/api/function/fixture/key-page-sole.entity";
import { ApiControllerAssertRouteRangeRead } from "@utility/api/controller/assert/route/range-read.utility";
import { DataSource } from "typeorm";
import { beforeAll, describe, expect, it } from "vitest";

const SOURCE: string = 'Controller "LedgerController" route "get"';

/**
 * Builds the path plan of a ledger keyed by (createdAt, id).
 * @param {ReadonlyArray<string>} rangeFields - Path fields matched by the millisecond they name.
 * @returns {IApiControllerPathPlan} The path plan.
 */
function createPathPlan(rangeFields: ReadonlyArray<string>): IApiControllerPathPlan {
	return { controllerName: "LedgerController", isDefaultRowPath: true, isKeyCovered: true, isRowPathDeclared: false, primaryFields: ["createdAt", "id"], rangeFields, rowParameters: [], scopeParameters: [], signature: "" } as unknown as IApiControllerPathPlan;
}

describe("ApiControllerAssertRouteRangeRead", () => {
	let mysql: DataSource;

	beforeAll(async () => {
		// A stub driver keeps TypeORM from loading a mysql package, which the project does not install; the test never connects.
		mysql = new DataSource({ connectorPackage: "mysql2", database: "ledger", driver: { isStub: true }, entities: [KeyPageSoleEagerEntryEntity, KeyPageSoleEntryEntity, KeyPageSoleOwnerEntity], type: "mysql" } as unknown as DataSourceOptions);
		await (mysql as unknown as { buildMetadatas: () => Promise<void> }).buildMetadatas();
	});

	it("fails startup when GET over a millisecond path loads an eager relation on MySQL", () => {
		expect(() => {
			ApiControllerAssertRouteRangeRead(mysql.getRepository(KeyPageSoleEagerEntryEntity), createPathPlan(["createdAt"]), undefined, SOURCE);
		}).toThrow(`${SOURCE}, binding "createdAt" in its path, reads a row by the millisecond its path names and loads relation "owner" of entity "KeyPageSoleEagerEntryEntity": the mysql driver`);
	});

	it("fails startup when GET over a millisecond path loads a response relation on MySQL", () => {
		expect(() => {
			ApiControllerAssertRouteRangeRead(mysql.getRepository(KeyPageSoleEntryEntity), createPathPlan(["createdAt"]), { relations: { response: { load: { include: { owner: true } } } } } as never, SOURCE);
		}).toThrow('loads relation "owner" of entity "KeyPageSoleEntryEntity"');
	});

	it.each([
		["a GET that loads no relation", KeyPageSoleEntryEntity, ["createdAt"], undefined],
		["an exact path", KeyPageSoleEagerEntryEntity, [], undefined],
		["a disabled GET", KeyPageSoleEagerEntryEntity, ["createdAt"], { generation: { isEnabled: false } }],
	])("starts %s on MySQL", (_label: string, entity: new () => object, rangeFields: ReadonlyArray<string>, route: unknown) => {
		expect(() => {
			ApiControllerAssertRouteRangeRead(mysql.getRepository(entity), createPathPlan(rangeFields), route as never, SOURCE);
		}).not.toThrow();
	});

	it("starts without a compiled path plan", () => {
		expect(() => {
			ApiControllerAssertRouteRangeRead(mysql.getRepository(KeyPageSoleEagerEntryEntity), undefined, undefined, SOURCE);
		}).not.toThrow();
	});
});
