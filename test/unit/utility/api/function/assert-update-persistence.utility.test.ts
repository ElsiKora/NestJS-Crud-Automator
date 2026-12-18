import { EApiFunctionTransactionMode, EApiFunctionUpdatePersistenceMode } from "@enum/decorator/api";
import { ApiFunctionAssertUpdatePersistence } from "@utility/api/function/assert-update-persistence.utility";
import { describe, expect, it } from "vitest";

class ItemService {}

const MESSAGE_SUFFIX: string = "PATCH persistence needs transaction mode REQUIRED or MANDATORY";

describe("ApiFunctionAssertUpdatePersistence", () => {
	it.each([undefined, EApiFunctionTransactionMode.NONE, EApiFunctionTransactionMode.SUPPORTS])("refuses PATCH in transaction mode %s", (mode) => {
		expect(() => ApiFunctionAssertUpdatePersistence(ItemService, "update", EApiFunctionUpdatePersistenceMode.PATCH, mode)).toThrow(`[NestJS-Crud-Automator] Function "ItemService.update": ${MESSAGE_SUFFIX}`);
	});

	it.each([EApiFunctionTransactionMode.REQUIRED, EApiFunctionTransactionMode.MANDATORY])("admits PATCH in transaction mode %s", (mode) => {
		expect(() => ApiFunctionAssertUpdatePersistence(ItemService, "update", EApiFunctionUpdatePersistenceMode.PATCH, mode)).not.toThrow();
	});

	it.each([undefined, EApiFunctionUpdatePersistenceMode.SAVE])("admits persistence mode %s in any transaction mode", (persistenceMode) => {
		expect(() => ApiFunctionAssertUpdatePersistence(ItemService, "update", persistenceMode, EApiFunctionTransactionMode.NONE)).not.toThrow();
	});

	it.each(["MERGE", "patch", ""])("refuses the unknown persistence mode %j in any transaction mode", (persistenceMode: string) => {
		expect(() => ApiFunctionAssertUpdatePersistence(ItemService, "update", persistenceMode as EApiFunctionUpdatePersistenceMode, EApiFunctionTransactionMode.REQUIRED)).toThrow(`[NestJS-Crud-Automator] Function "ItemService.update": unknown UPDATE persistence mode "${persistenceMode}", expected SAVE or PATCH`);
	});

	it.each([
		["a class", ItemService, "ItemService"],
		["a prototype", ItemService.prototype, "ItemService"],
		["an instance", new ItemService(), "ItemService"],
		["an anonymous target", Object.create(null) as object, "UnknownService"],
	])("names the service from %s", (_label: string, target: unknown, name: string) => {
		expect(() => ApiFunctionAssertUpdatePersistence(target, "rename", EApiFunctionUpdatePersistenceMode.PATCH, EApiFunctionTransactionMode.SUPPORTS)).toThrow(`Function "${name}.rename": ${MESSAGE_SUFFIX}`);
	});
});
