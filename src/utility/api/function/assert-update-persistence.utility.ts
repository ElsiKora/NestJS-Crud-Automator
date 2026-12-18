import { EApiFunctionTransactionMode } from "@enum/decorator/api";
import { EApiFunctionUpdatePersistenceMode } from "@enum/decorator/api/function/update-persistence-mode.enum";
import { ErrorException } from "@utility/error/exception.utility";

/**
 * Rejects, when the service is declared, a generated update whose persistence mode is neither SAVE nor PATCH, or in PATCH persistence whose transaction mode is not REQUIRED or MANDATORY.
 * PATCH reads the row and writes the supplied columns as two statements, so both must run in one transaction; a server configured otherwise cannot serve any update, so the application must not start.
 * @param {unknown} target - Service that declares the update: its class, its prototype or an instance.
 * @param {string} methodName - Name of the update method.
 * @param {EApiFunctionUpdatePersistenceMode | undefined} persistenceMode - Declared persistence mode, SAVE when omitted.
 * @param {EApiFunctionTransactionMode | undefined} transactionMode - Declared transaction mode, SUPPORTS when omitted.
 * @throws {Error} When the persistence mode is unknown, or PATCH is declared with a transaction mode other than REQUIRED or MANDATORY.
 */
export function ApiFunctionAssertUpdatePersistence(target: unknown, methodName: string, persistenceMode: EApiFunctionUpdatePersistenceMode | undefined, transactionMode: EApiFunctionTransactionMode | undefined): void {
	if (persistenceMode !== undefined && persistenceMode !== EApiFunctionUpdatePersistenceMode.SAVE && persistenceMode !== EApiFunctionUpdatePersistenceMode.PATCH) {
		throw ErrorException(`Function "${readServiceName(target)}.${methodName}": unknown UPDATE persistence mode "${String(persistenceMode)}", expected SAVE or PATCH`);
	}

	if (persistenceMode !== EApiFunctionUpdatePersistenceMode.PATCH) return;

	if (transactionMode === EApiFunctionTransactionMode.REQUIRED || transactionMode === EApiFunctionTransactionMode.MANDATORY) return;

	throw ErrorException(`Function "${readServiceName(target)}.${methodName}": PATCH persistence needs transaction mode REQUIRED or MANDATORY`);
}

/**
 * Reads the class name of the service a decorator received.
 * @param {unknown} target - The class, its prototype or an instance.
 * @returns {string} The class name, "UnknownService" when there is none.
 */
function readServiceName(target: unknown): string {
	if (typeof target === "function") return target.name || "UnknownService";

	if (target !== null && typeof target === "object") {
		const owner: unknown = (target as { constructor?: unknown }).constructor;

		if (typeof owner === "function" && owner.name) return owner.name;
	}

	return "UnknownService";
}
