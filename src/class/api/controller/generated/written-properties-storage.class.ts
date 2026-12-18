import type { AsyncLocalStorage } from "node:async_hooks";

import type { IApiControllerGeneratedWrittenPropertiesEntry } from "@interface/class/api/controller/generated/written-properties-entry.interface";

import { AsyncLocalStorage as NodeAsyncLocalStorage } from "node:async_hooks";

/**
 * Carries the properties a built-in create or update function writes for a generated write route back to the route.
 * The function of the route's entity that receives the route's own body claims the entry. It records the properties its before subscribers left right before its write statement and clears them once that statement succeeds, so only a failure of the statement itself carries them, and a refusal names a body property only when the value the client sent is the value that statement wrote.
 */
export class ApiControllerGeneratedWrittenPropertiesStorage {
	private static readonly FAILED: WeakMap<object, Readonly<Record<string, unknown>>> = new WeakMap<object, Readonly<Record<string, unknown>>>();

	private static readonly STORAGE: AsyncLocalStorage<IApiControllerGeneratedWrittenPropertiesEntry> = new NodeAsyncLocalStorage<IApiControllerGeneratedWrittenPropertiesEntry>();

	/**
	 * Claims the entry of the route that called the function of this entity with this body.
	 * @param {object | undefined} input - Properties the function received, undefined when a direct call passed none.
	 * @param {object} entity - Entity class the function writes.
	 * @returns {((properties?: object) => void) | undefined} Recorder of the properties the write statement writes, which clears them when called without properties, or undefined when no generated route waits for this call.
	 */
	public static claim(input: object | undefined, entity: object): ((properties?: object) => void) | undefined {
		const entry: IApiControllerGeneratedWrittenPropertiesEntry | undefined = this.STORAGE.getStore();

		if (!entry || entry.input !== input || entry.entity !== entity || entry.isClaimed) {
			return undefined;
		}

		entry.isClaimed = true;

		return (properties?: object): void => {
			entry.properties = properties ? { ...(properties as Record<string, unknown>) } : undefined;
		};
	}

	/**
	 * Reads the properties the write statement that failed with this error wrote.
	 * @param {unknown} error - Error the write failed with.
	 * @returns {Readonly<Record<string, unknown>> | undefined} The properties, or undefined when no write statement of the route's built-in function failed with it.
	 */
	public static readFailed(error: unknown): Readonly<Record<string, unknown>> | undefined {
		return typeof error === "object" && error !== null ? this.FAILED.get(error) : undefined;
	}

	/**
	 * Runs a write call and keeps the properties of a write statement that failed with the error the call fails with.
	 * @template T - Result of the write call.
	 * @param {object} input - Properties the route passes to the function.
	 * @param {object} entity - Entity class of the route.
	 * @param {() => Promise<T>} callback - The write call.
	 * @returns {Promise<T>} Result of the write call.
	 */
	public static async run<T>(input: object, entity: object, callback: () => Promise<T>): Promise<T> {
		const entry: IApiControllerGeneratedWrittenPropertiesEntry = { entity, input, isClaimed: false };

		try {
			return await this.STORAGE.run(entry, callback);
		} catch (error) {
			if (entry.properties && typeof error === "object" && error !== null) {
				this.FAILED.set(error, entry.properties);
			}

			throw error;
		}
	}
}
