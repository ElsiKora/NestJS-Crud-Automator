import "reflect-metadata";

import { Column, Entity, PrimaryColumn } from "typeorm";
import { describe, expect, it } from "vitest";

import { ApiController, ApiPropertyDescribe, EApiPropertyDateIdentifier, EApiPropertyDateType, EApiPropertyDescribeType, EApiPropertyStringType, EApiRouteType } from "../../../../../src/index";
import { ApiControllerPathPlanGet } from "../../../../../src/utility/api/controller/path";

const TEXT_PROPERTY: Parameters<typeof ApiPropertyDescribe>[0] = { description: "text", exampleValue: "value", format: EApiPropertyStringType.STRING, maxLength: 64, minLength: 1, pattern: "/^.+$/", type: EApiPropertyDescribeType.STRING };
const INSTANT_PROPERTY: Parameters<typeof ApiPropertyDescribe>[0] = { format: EApiPropertyDateType.DATE_TIME, identifier: EApiPropertyDateIdentifier.CREATED_AT, type: EApiPropertyDescribeType.DATE };
const DISABLED_ROUTE = { generation: { isEnabled: false } } as const;

@Entity("row_path_contract_composites")
class RowPathContractCompositeEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public tenantId!: string;

	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@Column({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public name!: string;
}

@Entity("row_path_contract_singles")
class RowPathContractSingleEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;
}

@Entity("row_path_contract_micro_ledgers")
class RowPathContractMicroLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "timestamptz" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_default_ledgers")
class RowPathContractDefaultPrecisionLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ type: "timestamptz" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_local_ledgers")
class RowPathContractLocalLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 3, type: "timestamp" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_milli_ledgers")
class RowPathContractMilliLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 3, type: "timestamptz" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

// MySQL and MariaDB keep microseconds in datetime(6); SQLite ignores the precision a datetime declares.
@Entity("row_path_contract_micro_datetime_ledgers")
class RowPathContractMicroDatetimeLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "datetime" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_datetime_ledgers")
class RowPathContractDatetimeLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ type: "datetime" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_milli_datetime_ledgers")
class RowPathContractMilliDatetimeLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 3, type: "datetime" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_quarter_ledgers")
class RowPathContractQuarterLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 4, type: "timestamp with time zone" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_micro_local_ledgers")
class RowPathContractMicroLocalLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "timestamp" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_offset_ledgers")
class RowPathContractOffsetLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 6, type: "datetimeoffset" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_tick_datetime_ledgers")
class RowPathContractTickDatetimeLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 7, type: "datetime" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_zoneless_ledgers")
class RowPathContractZonelessLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 3, type: "timestamp without time zone" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_datetime2_ledgers")
class RowPathContractDatetime2LedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 3, type: "datetime2" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

@Entity("row_path_contract_milli_offset_ledgers")
class RowPathContractMilliOffsetLedgerEntity {
	@PrimaryColumn({ type: "varchar" })
	@ApiPropertyDescribe(TEXT_PROPERTY)
	public id!: string;

	@PrimaryColumn({ precision: 3, type: "datetimeoffset" })
	@ApiPropertyDescribe(INSTANT_PROPERTY)
	public createdAt!: Date;
}

class ManualParametersDto {}

const READ_ONLY_ROUTES: object = { [EApiRouteType.DELETE]: DISABLED_ROUTE, [EApiRouteType.PARTIAL_UPDATE]: DISABLED_ROUTE, [EApiRouteType.UPDATE]: DISABLED_ROUTE };

let controllerCount: number = 0;

/**
 * Decorates a fresh controller, which is the moment a controller configuration fails startup.
 * @param {object} properties - Controller properties besides the entity defaults.
 * @param {object} [entity] - Entity of the controller.
 * @returns {new () => object} The decorated controller.
 */
function compile(properties: object, entity: object = RowPathContractCompositeEntity): new () => object {
	controllerCount += 1;

	const name: string = `RowPathContract${String(controllerCount)}Controller`;
	const controller = { [name]: class {} }[name] as new () => object;

	ApiController({ entity, path: "contract", routes: {}, ...properties } as never)(controller as never);

	return controller;
}

describe("rowPath contract", () => {
	it.each([
		["an empty list", { fields: [] }, "rowPath fields must be a non-empty array"],
		["an unknown column", { fields: ["missing"] }, 'rowPath field "missing" is not a primary key column of the entity'],
		["a column outside the key", { fields: ["name"] }, 'rowPath field "name" is not a primary key column of the entity'],
		["a repeated column", { fields: ["id", "id"] }, 'rowPath field "id" is listed more than once'],
		["an unsafe name", { fields: ["__proto__"] }, "rowPath fields[0] must be a safe entity field name"],
		["a value that is not a field name", { fields: [1] }, "rowPath fields[0] must be a safe entity field name"],
		["an unsupported key", { fields: ["id"], order: [] }, "rowPath must contain exactly fields"],
		["a value that is not an object", "id", "rowPath must be a plain object"],
	])("fails startup on %s", (_label: string, rowPath: unknown, expected: string) => {
		expect(() => {
			compile({ rowPath });
		}).toThrow(expected);
	});

	it("does not invoke an accessor on a hostile list", () => {
		let isRead: boolean = false;
		const fields: Array<string> = ["id"];

		Object.defineProperty(fields, "0", {
			enumerable: true,
			get: (): string => {
				isRead = true;

				return "id";
			},
		});

		expect(() => {
			compile({ rowPath: { fields } });
		}).toThrow("must be an enumerable data property");
		expect(isRead).toBe(false);
	});

	it("takes a reduced and a reordered list of key columns", () => {
		expect(() => {
			compile({ rowPath: { fields: ["id"] } });
			compile({ rowPath: { fields: ["id", "tenantId"] } });
		}).not.toThrow();
	});

	it("refuses a column pathScope already binds", () => {
		expect(() => {
			compile({ path: "contract/:tenantId", pathScope: { parameters: [{ field: "tenantId", parameter: "tenantId" }] }, rowPath: { fields: ["id", "tenantId"] } });
		}).toThrow('rowPath field "tenantId" is already bound by pathScope');
	});

	it("refuses to combine with a manual PARAMETERS DTO on the route", () => {
		expect(() => {
			compile({ rowPath: { fields: ["id"] }, routes: { [EApiRouteType.GET]: { dto: { parameters: ManualParametersDto } } } });
		}).toThrow("pathScope and rowPath cannot be combined with a manual PARAMETERS DTO on the generated get route");
	});

	it("a default composite key keeps a manual PARAMETERS DTO", () => {
		expect(() => {
			compile({ routes: { [EApiRouteType.GET]: { dto: { parameters: ManualParametersDto } } } });
		}).not.toThrow();
	});

	it("starts a single key column on its default path, and with rowPath naming it", () => {
		expect(() => {
			compile({}, RowPathContractSingleEntity);
			compile({ rowPath: { fields: ["id"] } }, RowPathContractSingleEntity);
		}).not.toThrow();
	});

	describe("a date and time key column in the path of a composite key", () => {
		it.each([
			["precision 3", RowPathContractLocalLedgerEntity],
			["precision 6", RowPathContractMicroLocalLedgerEntity],
		])("fails startup on a timestamp with %s, which names its instant through a time zone outside the request on every driver", (_label: string, entity: object) => {
			expect(() => {
				compile({}, entity);
			}).toThrow(
				'path field "createdAt" of a composite key is a timestamp column. PostgreSQL and CockroachDB store it as a wall-clock time without a time zone, and MySQL and MariaDB convert it through the session time zone, so the instant a path value names depends on a time zone outside the request, and a daylight saving fall-back hour names two instants: a path instant cannot name its rows. Use timestamptz on PostgreSQL or CockroachDB, datetime on MySQL or MariaDB, or leave it out of rowPath',
			);
		});

		it.each([
			["timestamp without time zone", RowPathContractZonelessLedgerEntity],
			["datetime2", RowPathContractDatetime2LedgerEntity],
		])("fails startup on a %s, whose wall-clock value names no instant", (columnType: string, entity: object) => {
			expect(() => {
				compile({}, entity);
			}).toThrow(`path field "createdAt" of a composite key is a ${columnType} column, which stores a wall-clock time without a time zone: its instant depends on the process time zone and a daylight saving fall-back hour names two instants, so a path instant cannot name its rows. Use timestamptz on PostgreSQL or CockroachDB, datetimeoffset with precision 0 to 3 on SQL Server, or leave it out of rowPath`);
		});

		it.each([
			["a datetimeoffset with precision 6", RowPathContractOffsetLedgerEntity],
			["a datetime with precision 7", RowPathContractTickDatetimeLedgerEntity],
		])("fails startup on %s", (_label: string, entity: object) => {
			expect(() => {
				compile({}, entity);
			}).toThrow('path field "createdAt" of a composite key must be a timestamptz column with no precision or precision 0 to 6, a datetime column with no precision or precision 0 to 6, or a datetimeoffset column with precision 0 to 3: leave it out of rowPath or change the column');
		});

		it.each([
			["a timestamptz with precision 3", RowPathContractMilliLedgerEntity],
			["a datetime with no precision", RowPathContractDatetimeLedgerEntity],
			["a datetime with precision 3", RowPathContractMilliDatetimeLedgerEntity],
			["a datetimeoffset with precision 3", RowPathContractMilliOffsetLedgerEntity],
		])("starts every row route with %s and matches the exact instant", (_label: string, entity: object) => {
			const controller: new () => object = compile({}, entity);

			for (const methodName of ["get", "update", "partialUpdate", "delete"]) {
				expect(ApiControllerPathPlanGet(controller.prototype as object, methodName)?.rangeFields).toEqual([]);
			}
		});

		it.each([
			["a timestamptz with precision 6", RowPathContractMicroLedgerEntity],
			["a timestamptz with the default precision", RowPathContractDefaultPrecisionLedgerEntity],
			["a timestamp with time zone with precision 4", RowPathContractQuarterLedgerEntity],
			["a datetime with precision 6", RowPathContractMicroDatetimeLedgerEntity],
		])("starts GET with %s and matches the millisecond the path names", (_label: string, entity: object) => {
			const controller: new () => object = compile({ routes: READ_ONLY_ROUTES }, entity);

			expect(ApiControllerPathPlanGet(controller.prototype as object, "get")?.rangeFields).toEqual(["createdAt"]);
		});

		it.each([EApiRouteType.UPDATE, EApiRouteType.PARTIAL_UPDATE, EApiRouteType.DELETE])("fails startup on an enabled %s route over a millisecond path", (method: EApiRouteType) => {
			const routes: Record<string, unknown> = { [EApiRouteType.DELETE]: DISABLED_ROUTE, [EApiRouteType.PARTIAL_UPDATE]: DISABLED_ROUTE, [EApiRouteType.UPDATE]: DISABLED_ROUTE };

			delete routes[method];

			expect(() => {
				compile({ routes }, RowPathContractDefaultPrecisionLedgerEntity);
			}).toThrow(`generated ${method} route binds "createdAt" in its path, a key column that keeps values finer than a millisecond: its path value names a millisecond, which may hold several rows, and a write cannot address a row a JavaScript Date does not reproduce. Declare the column with precision 0 to 3, so the database rounds what it stores, now() included, to the millisecond and the path matches it exactly, or disable the ${method} route`);
		});

		it.each([EApiRouteType.UPDATE, EApiRouteType.PARTIAL_UPDATE, EApiRouteType.DELETE])("fails startup on an enabled %s route over a millisecond path with a manual PARAMETERS DTO", (method: EApiRouteType) => {
			const routes: Record<string, unknown> = { [EApiRouteType.DELETE]: DISABLED_ROUTE, [EApiRouteType.PARTIAL_UPDATE]: DISABLED_ROUTE, [EApiRouteType.UPDATE]: DISABLED_ROUTE };

			routes[method] = { dto: { parameters: ManualParametersDto } };

			expect(() => {
				compile({ routes }, RowPathContractDefaultPrecisionLedgerEntity);
			}).toThrow(`generated ${method} route binds "createdAt" in its path, a key column that keeps values finer than a millisecond`);
		});

		it("keeps GET with a manual PARAMETERS DTO on a millisecond path and matches the millisecond", () => {
			const controller: new () => object = compile({ routes: { ...READ_ONLY_ROUTES, [EApiRouteType.GET]: { dto: { parameters: ManualParametersDto } } } }, RowPathContractDefaultPrecisionLedgerEntity);

			expect(ApiControllerPathPlanGet(controller.prototype as object, "get")?.rangeFields).toEqual(["createdAt"]);
		});

		it("keeps CREATE and GET_LIST on a millisecond path", () => {
			expect(() => {
				compile({ routes: READ_ONLY_ROUTES }, RowPathContractMicroDatetimeLedgerEntity);
			}).not.toThrow();
		});

		it("starts once rowPath leaves the column out, as a partitioned ledger needs", () => {
			expect(() => {
				compile({ rowPath: { fields: ["id"] } }, RowPathContractMicroLedgerEntity);
			}).not.toThrow();
		});
	});
});

describe("pathScope contract on a composite key", () => {
	it("refuses a row route when pathScope binds every key column", () => {
		expect(() => {
			compile({
				path: "contract/:tenantId/:id",
				pathScope: {
					parameters: [
						{ field: "tenantId", parameter: "tenantId" },
						{ field: "id", parameter: "id" },
					],
				},
			});
		}).toThrow("binds every primary key column in pathScope, so the generated");
	});

	it("takes every key column bound on a controller with only CREATE and GET_LIST", () => {
		expect(() => {
			compile({
				path: "contract/:tenantId/:id",
				pathScope: {
					parameters: [
						{ field: "tenantId", parameter: "tenantId" },
						{ field: "id", parameter: "id" },
					],
				},
				routes: { [EApiRouteType.DELETE]: DISABLED_ROUTE, [EApiRouteType.GET]: DISABLED_ROUTE, [EApiRouteType.PARTIAL_UPDATE]: DISABLED_ROUTE, [EApiRouteType.UPDATE]: DISABLED_ROUTE },
			});
		}).not.toThrow();
	});

	it("refuses a GET identity alias over two row columns", () => {
		expect(() => {
			compile({ routes: { [EApiRouteType.GET]: { identity: { parameter: "orderId" } } } });
		}).toThrow("Generated identity aliases one path field");
	});

	it("takes a GET identity alias over the one row column left", () => {
		expect(() => {
			compile({ path: "contract/:tenantId", pathScope: { parameters: [{ field: "tenantId", parameter: "tenantId" }] }, routes: { [EApiRouteType.GET]: { identity: { parameter: "orderId" } } } });
		}).not.toThrow();
	});
});

describe("controllers without an enabled generated route", () => {
	const ALL_DISABLED = { [EApiRouteType.CREATE]: DISABLED_ROUTE, [EApiRouteType.DELETE]: DISABLED_ROUTE, [EApiRouteType.GET]: DISABLED_ROUTE, [EApiRouteType.GET_LIST]: DISABLED_ROUTE, [EApiRouteType.PARTIAL_UPDATE]: DISABLED_ROUTE, [EApiRouteType.UPDATE]: DISABLED_ROUTE };

	it.each([["a/:a/b/:b/c/:c/d/:d"], ["files/*splat"], ["items{/:section}"]])("start on %s", (path: string) => {
		expect(() => {
			compile({ path, routes: ALL_DISABLED });
		}).not.toThrow();
	});

	it("still validate a declared pathScope and rowPath", () => {
		expect(() => {
			compile({ path: "a/:a", pathScope: { parameters: [] }, routes: ALL_DISABLED });
		}).toThrow("pathScope parameters must be a non-empty array");
		expect(() => {
			compile({ path: "a/:a", routes: ALL_DISABLED, rowPath: { fields: [] } });
		}).toThrow("rowPath fields must be a non-empty array");
	});

	it.each([
		["an unbound parameter", "a/:a", 'path parameter "a" is not bound to an entity field'],
		["a wildcard", "files/*splat", 'path parameter "splat" is a wildcard'],
		["an optional parameter", "items{/:section}", 'path parameter "section" is optional'],
	])("fail once a generated route is enabled, on %s", (_label: string, path: string, expected: string) => {
		expect(() => {
			compile({ path, routes: { ...ALL_DISABLED, [EApiRouteType.GET]: {} } });
		}).toThrow(expected);
	});
});
