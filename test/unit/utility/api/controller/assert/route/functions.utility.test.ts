import type { IApiControllerProperties, IApiFunctionProperties } from "@interface/decorator/api";

import { ApiControllerGeneratedDisabledFunction } from "@class/api/controller/generated/disabled-function.class";
import { ApiFunctionCreate } from "@decorator/api/function/create.decorator";
import { ApiFunctionDelete } from "@decorator/api/function/delete.decorator";
import { ApiFunctionGet } from "@decorator/api/function/get/decorator";
import { ApiFunctionUpdate } from "@decorator/api/function/update.decorator";
import { EApiControllerGetListQueryPaginationMode, EApiControllerRequestTarget, EApiFunctionTransactionMode, EApiFunctionType, EApiRouteType } from "@enum/decorator/api";
import { ApiControllerAssertRouteFunctions } from "@utility/api/controller/assert";
import { describe, expect, it } from "vitest";

import { RuntimeRouteEntity } from "@test/unit/class/api/route/runtime/fixture";

type TCheckedFunctionType = EApiFunctionType.CREATE | EApiFunctionType.DELETE | EApiFunctionType.GET | EApiFunctionType.UPDATE;

const DISABLED: { generation: { isEnabled: false } } = { generation: { isEnabled: false } };

const DECORATORS: Record<TCheckedFunctionType, (properties: IApiFunctionProperties<RuntimeRouteEntity>) => (target: unknown, propertyKey: string, descriptor: PropertyDescriptor) => PropertyDescriptor> = {
	[EApiFunctionType.CREATE]: ApiFunctionCreate,
	[EApiFunctionType.DELETE]: ApiFunctionDelete,
	[EApiFunctionType.GET]: ApiFunctionGet,
	[EApiFunctionType.UPDATE]: ApiFunctionUpdate,
};

const ALL_SUPPORTS: Record<TCheckedFunctionType, EApiFunctionTransactionMode> = {
	[EApiFunctionType.CREATE]: EApiFunctionTransactionMode.SUPPORTS,
	[EApiFunctionType.DELETE]: EApiFunctionTransactionMode.SUPPORTS,
	[EApiFunctionType.GET]: EApiFunctionTransactionMode.SUPPORTS,
	[EApiFunctionType.UPDATE]: EApiFunctionTransactionMode.SUPPORTS,
};

/**
 * Builds a service whose functions are decorated with one transaction mode each, or not decorated.
 * @param {Partial<Record<TCheckedFunctionType, EApiFunctionTransactionMode>>} modes - Transaction mode of each decorated function; a function left out is a plain method.
 * @param {TCheckedFunctionType} [missing] - A function the service does not have at all.
 * @returns {object} Service instance.
 */
function createService(modes: Partial<Record<TCheckedFunctionType, EApiFunctionTransactionMode>>, missing?: TCheckedFunctionType): object {
	class AssertFunctionsService {}

	for (const functionType of (Object.keys(DECORATORS) as Array<TCheckedFunctionType>).filter((candidate: TCheckedFunctionType): boolean => candidate !== missing)) {
		const descriptor: PropertyDescriptor = { configurable: true, value: async (): Promise<RuntimeRouteEntity> => ({ id: "row" }), writable: true };
		const mode: EApiFunctionTransactionMode | undefined = modes[functionType];

		if (mode) {
			DECORATORS[functionType]({ entity: RuntimeRouteEntity, transaction: { mode } })(AssertFunctionsService.prototype, functionType, descriptor);
		}

		Object.defineProperty(AssertFunctionsService.prototype, functionType, descriptor);
	}

	return new AssertFunctionsService();
}

/**
 * Builds controller properties that enable one generated route in one transaction mode.
 * @param {EApiRouteType} routeType - The enabled route.
 * @param {EApiFunctionTransactionMode} [routeMode] - Transaction mode of that route.
 * @returns {IApiControllerProperties<RuntimeRouteEntity>} Controller properties.
 */
function createProperties(routeType: EApiRouteType, routeMode?: EApiFunctionTransactionMode): IApiControllerProperties<RuntimeRouteEntity> {
	const routes: Record<string, object> = Object.fromEntries(Object.values(EApiRouteType).map((candidate: EApiRouteType): [string, object] => [candidate, candidate === routeType ? (routeMode ? { transaction: { mode: routeMode } } : {}) : DISABLED]));

	return { entity: RuntimeRouteEntity, routes } as unknown as IApiControllerProperties<RuntimeRouteEntity>;
}

const MODE_CASES: ReadonlyArray<[EApiFunctionTransactionMode, EApiFunctionTransactionMode | undefined, boolean]> = [
	[EApiFunctionTransactionMode.MANDATORY, EApiFunctionTransactionMode.NONE, true],
	[EApiFunctionTransactionMode.MANDATORY, EApiFunctionTransactionMode.SUPPORTS, true],
	[EApiFunctionTransactionMode.MANDATORY, undefined, true],
	[EApiFunctionTransactionMode.MANDATORY, EApiFunctionTransactionMode.REQUIRED, false],
	[EApiFunctionTransactionMode.MANDATORY, EApiFunctionTransactionMode.MANDATORY, false],
	[EApiFunctionTransactionMode.NONE, EApiFunctionTransactionMode.REQUIRED, true],
	[EApiFunctionTransactionMode.NONE, EApiFunctionTransactionMode.MANDATORY, true],
	[EApiFunctionTransactionMode.NONE, EApiFunctionTransactionMode.SUPPORTS, false],
	[EApiFunctionTransactionMode.NONE, EApiFunctionTransactionMode.NONE, false],
	[EApiFunctionTransactionMode.REQUIRED, EApiFunctionTransactionMode.NONE, false],
	[EApiFunctionTransactionMode.SUPPORTS, EApiFunctionTransactionMode.MANDATORY, false],
];

/**
 * Picks the route mode under which every other function of a mode case runs.
 * @param {EApiFunctionTransactionMode | undefined} routeMode - Route mode of the case.
 * @returns {EApiFunctionTransactionMode} A mode that runs under that route mode.
 */
function createFittingMode(routeMode: EApiFunctionTransactionMode | undefined): EApiFunctionTransactionMode {
	return routeMode === EApiFunctionTransactionMode.NONE ? EApiFunctionTransactionMode.NONE : EApiFunctionTransactionMode.SUPPORTS;
}

describe("ApiControllerAssertRouteFunctions", () => {
	it.each<[EApiRouteType, TCheckedFunctionType, string]>([
		[EApiRouteType.CREATE, EApiFunctionType.CREATE, "writes through"],
		[EApiRouteType.CREATE, EApiFunctionType.GET, "reads its response through"],
		[EApiRouteType.DELETE, EApiFunctionType.DELETE, "writes through"],
		[EApiRouteType.GET, EApiFunctionType.GET, "reads its response through"],
		[EApiRouteType.PARTIAL_UPDATE, EApiFunctionType.UPDATE, "writes through"],
		[EApiRouteType.PARTIAL_UPDATE, EApiFunctionType.GET, "reads its response through"],
		[EApiRouteType.UPDATE, EApiFunctionType.UPDATE, "writes through"],
		[EApiRouteType.UPDATE, EApiFunctionType.GET, "reads its response through"],
	])("refuses route %s whose %s function is a plain method, and says to move its logic out", (routeType: EApiRouteType, functionType: TCheckedFunctionType, purpose: string) => {
		const modes: Partial<Record<TCheckedFunctionType, EApiFunctionTransactionMode>> = { ...ALL_SUPPORTS };
		delete modes[functionType];
		const name: string = functionType.toUpperCase();

		expect(() => ApiControllerAssertRouteFunctions(createProperties(routeType), createService(modes), "ItemController")).toThrow(
			`Controller "ItemController" route "${routeType}" ${purpose} the ${name} function of service "AssertFunctionsService", but its ${functionType} method is a plain method, not the ${name} function protected by its built-in decorator. Remove the method and let @ApiService define the function, and move its logic into ${name} function subscribers or a custom route`,
		);
	});

	it.each<[EApiRouteType, TCheckedFunctionType, string]>([
		[EApiRouteType.CREATE, EApiFunctionType.CREATE, "writes through"],
		[EApiRouteType.CREATE, EApiFunctionType.GET, "reads its response through"],
		[EApiRouteType.DELETE, EApiFunctionType.DELETE, "writes through"],
		[EApiRouteType.GET, EApiFunctionType.GET, "reads its response through"],
		[EApiRouteType.PARTIAL_UPDATE, EApiFunctionType.UPDATE, "writes through"],
		[EApiRouteType.PARTIAL_UPDATE, EApiFunctionType.GET, "reads its response through"],
		[EApiRouteType.UPDATE, EApiFunctionType.UPDATE, "writes through"],
		[EApiRouteType.UPDATE, EApiFunctionType.GET, "reads its response through"],
	])("refuses route %s whose service has no %s function", (routeType: EApiRouteType, functionType: TCheckedFunctionType, purpose: string) => {
		const modes: Partial<Record<TCheckedFunctionType, EApiFunctionTransactionMode>> = { ...ALL_SUPPORTS };
		delete modes[functionType];
		const name: string = functionType.toUpperCase();

		expect(() => ApiControllerAssertRouteFunctions(createProperties(routeType), createService(modes, functionType), "ItemController")).toThrow(`Controller "ItemController" route "${routeType}" ${purpose} the ${name} function of service "AssertFunctionsService", but that service has no ${name} function protected by its built-in decorator. Let @ApiService define it, or decorate a method with`);
	});

	describe("a function @ApiService disables", () => {
		/**
		 * Builds a service whose functions run in SUPPORTS, with the given functions disabled.
		 * @param {ReadonlyArray<EApiFunctionType>} functionTypes - Functions the service disables.
		 * @returns {object} Service instance.
		 */
		function createDisabledService(functionTypes: ReadonlyArray<EApiFunctionType>): object {
			const service: object = createService(ALL_SUPPORTS);

			for (const functionType of functionTypes) {
				ApiControllerGeneratedDisabledFunction.define(service, functionType);
			}

			return service;
		}

		it.each<[EApiRouteType, EApiFunctionType, string, string]>([
			[EApiRouteType.CREATE, EApiFunctionType.CREATE, "CREATE", "writes through"],
			[EApiRouteType.CREATE, EApiFunctionType.GET, "GET", "reads its response through"],
			[EApiRouteType.DELETE, EApiFunctionType.DELETE, "DELETE", "writes through"],
			[EApiRouteType.GET, EApiFunctionType.GET, "GET", "reads its response through"],
			[EApiRouteType.GET_LIST, EApiFunctionType.GET_LIST, "GET_LIST", "reads through"],
			[EApiRouteType.PARTIAL_UPDATE, EApiFunctionType.UPDATE, "UPDATE", "writes through"],
			[EApiRouteType.PARTIAL_UPDATE, EApiFunctionType.GET, "GET", "reads its response through"],
			[EApiRouteType.UPDATE, EApiFunctionType.UPDATE, "UPDATE", "writes through"],
			[EApiRouteType.UPDATE, EApiFunctionType.GET, "GET", "reads its response through"],
		])("refuses route %s when its %s function is disabled, naming the route and the service", (routeType: EApiRouteType, functionType: EApiFunctionType, name: string, purpose: string) => {
			expect(() => ApiControllerAssertRouteFunctions(createProperties(routeType), createDisabledService([functionType]), "ItemController")).toThrow(`Controller "ItemController" route "${routeType}" ${purpose} the ${name} function of service "AssertFunctionsService", but @ApiService disables that function with functions.${functionType}.generation.isEnabled: false. Disable the route with routes.${routeType}.generation.isEnabled: false, or enable the function.`);
		});

		it("refuses a CURSOR getList route when the GET_MANY function is disabled, and starts it when only GET_LIST is", () => {
			const properties: IApiControllerProperties<RuntimeRouteEntity> = createProperties(EApiRouteType.GET_LIST);
			(properties.routes as Record<string, object>)[EApiRouteType.GET_LIST] = { request: { [EApiControllerRequestTarget.QUERY]: { pagination: { mode: EApiControllerGetListQueryPaginationMode.CURSOR } } } };

			expect(() => ApiControllerAssertRouteFunctions(properties, createDisabledService([EApiFunctionType.GET_MANY]), "ItemController")).toThrow('Controller "ItemController" route "getList" reads through the GET_MANY function of service "AssertFunctionsService", but @ApiService disables that function with functions.getMany.generation.isEnabled: false.');
			expect(() => ApiControllerAssertRouteFunctions(properties, createDisabledService([EApiFunctionType.GET_LIST]), "ItemController")).not.toThrow();
		});

		it("starts a PAGE getList route when only the GET_MANY function is disabled", () => {
			expect(() => ApiControllerAssertRouteFunctions(createProperties(EApiRouteType.GET_LIST), createDisabledService([EApiFunctionType.GET_MANY]), "ItemController")).not.toThrow();
		});

		it("starts read routes on a service that disables every write function", () => {
			const service: object = createDisabledService([EApiFunctionType.CREATE, EApiFunctionType.DELETE, EApiFunctionType.UPDATE]);

			for (const routeType of [EApiRouteType.GET, EApiRouteType.GET_LIST]) {
				expect(() => ApiControllerAssertRouteFunctions(createProperties(routeType), service, "ItemController")).not.toThrow();
			}
		});

		it("does not check a disabled route", () => {
			const service: object = createDisabledService(Object.values(EApiFunctionType).filter((functionType: EApiFunctionType): boolean => functionType !== EApiFunctionType.CUSTOM));

			expect(() => ApiControllerAssertRouteFunctions({ entity: RuntimeRouteEntity, routes: Object.fromEntries(Object.values(EApiRouteType).map((routeType: EApiRouteType): [string, object] => [routeType, DISABLED])) } as unknown as IApiControllerProperties<RuntimeRouteEntity>, service, "ItemController")).not.toThrow();
		});
	});

	it("does not check route getList", () => {
		expect(() => ApiControllerAssertRouteFunctions(createProperties(EApiRouteType.GET_LIST), createService({}), "ItemController")).not.toThrow();
	});

	it("does not check a disabled route", () => {
		expect(() => ApiControllerAssertRouteFunctions({ entity: RuntimeRouteEntity, routes: Object.fromEntries(Object.values(EApiRouteType).map((routeType: EApiRouteType): [string, object] => [routeType, DISABLED])) } as unknown as IApiControllerProperties<RuntimeRouteEntity>, createService({}), "ItemController")).not.toThrow();
	});

	describe.each<[EApiRouteType, TCheckedFunctionType]>([
		[EApiRouteType.DELETE, EApiFunctionType.DELETE],
		[EApiRouteType.GET, EApiFunctionType.GET],
		[EApiRouteType.PARTIAL_UPDATE, EApiFunctionType.UPDATE],
		[EApiRouteType.UPDATE, EApiFunctionType.UPDATE],
		[EApiRouteType.UPDATE, EApiFunctionType.GET],
	])("route %s and its %s function", (routeType: EApiRouteType, functionType: TCheckedFunctionType) => {
		it.each(MODE_CASES)("with function mode %s and route mode %s refuses: %s", (functionMode: EApiFunctionTransactionMode, routeMode: EApiFunctionTransactionMode | undefined, isRefused: boolean) => {
			const fittingMode: EApiFunctionTransactionMode = createFittingMode(routeMode);
			const modes: Record<TCheckedFunctionType, EApiFunctionTransactionMode> = { [EApiFunctionType.CREATE]: fittingMode, [EApiFunctionType.DELETE]: fittingMode, [EApiFunctionType.GET]: fittingMode, [EApiFunctionType.UPDATE]: fittingMode, [functionType]: functionMode };
			const assertion: () => void = (): void => ApiControllerAssertRouteFunctions(createProperties(routeType, routeMode), createService(modes), "ItemController");

			if (isRefused) {
				expect(assertion).toThrow(`Controller "ItemController" route "${routeType}" runs in transaction mode ${routeMode ?? EApiFunctionTransactionMode.SUPPORTS}, but the ${functionType.toUpperCase()} function of service "AssertFunctionsService" runs in mode ${functionMode}`);
			} else {
				expect(assertion).not.toThrow();
			}
		});
	});

	describe.each<[TCheckedFunctionType]>([[EApiFunctionType.CREATE], [EApiFunctionType.GET]])("route create and its %s function", (functionType: TCheckedFunctionType) => {
		const HELD_ROUTE_MODES: ReadonlyArray<EApiFunctionTransactionMode | undefined> = [undefined, EApiFunctionTransactionMode.SUPPORTS, EApiFunctionTransactionMode.REQUIRED, EApiFunctionTransactionMode.MANDATORY];

		/**
		 * Runs the check on a create route whose other functions run in SUPPORTS.
		 * @param {EApiFunctionTransactionMode} functionMode - Mode of the checked function.
		 * @param {EApiFunctionTransactionMode | undefined} routeMode - Mode of the create route.
		 * @returns {() => void} The check.
		 */
		function createAssertion(functionMode: EApiFunctionTransactionMode, routeMode: EApiFunctionTransactionMode | undefined): () => void {
			const modes: Record<TCheckedFunctionType, EApiFunctionTransactionMode> = { ...ALL_SUPPORTS, [functionType]: functionMode };

			return (): void => ApiControllerAssertRouteFunctions(createProperties(EApiRouteType.CREATE, routeMode), createService(modes), "ItemController");
		}

		it.each(HELD_ROUTE_MODES)("starts a MANDATORY function under route mode %s, because a generated create always holds a transaction", (routeMode: EApiFunctionTransactionMode | undefined) => {
			expect(createAssertion(EApiFunctionTransactionMode.MANDATORY, routeMode)).not.toThrow();
		});

		it.each(HELD_ROUTE_MODES)("refuses a NONE function under route mode %s, because a generated create always holds a transaction", (routeMode: EApiFunctionTransactionMode | undefined) => {
			const name: string = functionType.toUpperCase();

			expect(createAssertion(EApiFunctionTransactionMode.NONE, routeMode)).toThrow(
				`Controller "ItemController" route "create" runs in transaction mode ${routeMode ?? EApiFunctionTransactionMode.SUPPORTS}, but the ${name} function of service "AssertFunctionsService" runs in mode NONE and refuses the transaction every generated create holds, so the route would fail ${functionType === EApiFunctionType.CREATE ? "when it writes" : "when it reads its response, after any write it made"}. Set the ${name} function mode to SUPPORTS or REQUIRED.`,
			);
		});

		it.each([EApiFunctionTransactionMode.SUPPORTS, EApiFunctionTransactionMode.REQUIRED, EApiFunctionTransactionMode.MANDATORY, EApiFunctionTransactionMode.NONE])("refuses route mode NONE with a %s function, because a generated create always runs in a transaction", (functionMode: EApiFunctionTransactionMode) => {
			expect(createAssertion(functionMode, EApiFunctionTransactionMode.NONE)).toThrow('Controller "ItemController" route "create" runs in transaction mode NONE, but a generated create always runs in a transaction, because it checks the row it stored before it commits. Set the route transaction mode to SUPPORTS, REQUIRED or MANDATORY.');
		});
	});
});
