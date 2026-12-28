import type { AsyncLocalStorage } from "node:async_hooks";

import type { IApiBaseEntity } from "@interface/api-base-entity.interface";
import type { IApiControllerGeneratedReadScopeEntry } from "@interface/class/api/controller/generated/read-scope-entry.interface";
import type { TApiAuthorizationScopeWhere } from "@type/class/api/authorization/scope-where.type";
import type { TApiControllerGeneratedScopeFunctionType } from "@type/class/api/controller/generated/scope-function-type.type";
import type { TApiFunctionGetProperties } from "@type/decorator/api/function";

import { AsyncLocalStorage as NodeAsyncLocalStorage } from "node:async_hooks";

import { ApiControllerGeneratedScopeWhereContract } from "@class/api/controller/generated/scope-where-contract.class";
import { ApiControllerGeneratedSecuritySnapshot } from "@class/api/controller/generated/security-snapshot.class";
import { EApiFunctionType } from "@enum/decorator/api";
import { AuthorizationScopeMergeWhere } from "@utility/authorization/scope-merge-where.utility";
import { ErrorException } from "@utility/error/exception.utility";

/**
 * Carries the final generated-route read predicate to exactly one decorated service call.
 * This is intentionally internal: direct service calls retain their ordinary subscriber contract.
 */
export class ApiControllerGeneratedReadScopeStorage {
	private static readonly STORAGE: AsyncLocalStorage<IApiControllerGeneratedReadScopeEntry> = new NodeAsyncLocalStorage<IApiControllerGeneratedReadScopeEntry>();

	public static captureWriteHydrationReadProperties<T extends object>(input: object, properties: T): T {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		if (!entry?.captureWriteHydrationReadProperties || !this.isWriteHydration(EApiFunctionType.GET, input)) {
			return properties;
		}

		if (entry.isWriteHydrationReadCaptured) {
			throw ErrorException("Write hydration read properties must be captured exactly once");
		}

		entry.isWriteHydrationReadCaptured = true;

		// The observer keeps its own copy and answers the options the read runs with, so a PATCH read can leave out the relation loads its write never uses.
		return ApiControllerGeneratedSecuritySnapshot.detach(entry.captureWriteHydrationReadProperties(ApiControllerGeneratedSecuritySnapshot.detach(properties))) as T;
	}

	public static claim<E extends IApiBaseEntity>(functionType: TApiControllerGeneratedScopeFunctionType, input: object): TApiAuthorizationScopeWhere<E> | undefined {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		if (entry?.functionType !== functionType || entry.input !== input) {
			return undefined;
		}

		if (entry.isClaimed) {
			throw ErrorException("Generated mandatory scope must be claimed exactly once");
		}

		entry.isClaimed = true;

		return entry.where;
	}

	/**
	 * Tells whether this input is the read of a generated PAGE GET_LIST route, whose total stops at a ceiling.
	 * @param {object} input - Original GET_LIST input.
	 * @returns {boolean} False for a direct service call, also one made while a generated route runs.
	 */
	public static isGeneratedList(input: object): boolean {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		return entry?.functionType === EApiFunctionType.GET_LIST && entry.input === input;
	}

	public static isReadMissed(input: object): boolean {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		return Boolean(entry?.isReadMissed && entry.input === input);
	}

	/**
	 * Tells whether the generated GET of this input must find at most one row, because its path names a millisecond of a key column.
	 * @param {object} input - Original GET input.
	 * @returns {boolean} Whether several matching rows answer `409`.
	 */
	public static isSoleRead(input: object): boolean {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		return Boolean(entry?.isSoleRead && entry.functionType === EApiFunctionType.GET && entry.input === input);
	}

	public static isWriteHydration(functionType: EApiFunctionType, input: object): boolean {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		return Boolean(entry?.isWriteHydration && entry.functionType === functionType && entry.input === input && entry.isClaimed);
	}

	public static markReadMissed(input: object): void {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		if (!entry) {
			return;
		}

		if (entry.input === input) {
			entry.isReadMissed = true;
		}
	}

	public static protect<E extends IApiBaseEntity, T extends { where?: TApiAuthorizationScopeWhere<E> }>(properties: T, mandatoryWhere: TApiAuthorizationScopeWhere<E>): T {
		const whereDescriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(properties, "where");

		if (whereDescriptor && (!whereDescriptor.enumerable || !("value" in whereDescriptor))) {
			throw ErrorException("Generated read function subscriber WHERE must be an enumerable data property");
		}

		const protectedProperties: T = Object.create(Object.getPrototypeOf(properties) as null | object) as T;

		for (const key of Reflect.ownKeys(properties)) {
			if (key === "cache" || key === "where") {
				continue;
			}

			const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(properties, key);

			if (descriptor) {
				Object.defineProperty(protectedProperties, key, descriptor);
			}
		}

		Object.defineProperty(protectedProperties, "cache", {
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			configurable: true,
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			enumerable: true,
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			value: false,
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			writable: true,
		});

		Object.defineProperty(protectedProperties, "where", {
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			configurable: true,
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			enumerable: true,
			value: ApiControllerGeneratedScopeWhereContract.merge(whereDescriptor && "value" in whereDescriptor ? (whereDescriptor.value as TApiAuthorizationScopeWhere<E>) : undefined, mandatoryWhere),
			// eslint-disable-next-line @elsikora/typescript/naming-convention
			writable: true,
		});

		return protectedProperties;
	}

	/**
	 * Reads whether the total of the running generated GET_LIST counted every matching row.
	 * @param {object} input - Original GET_LIST input.
	 * @returns {boolean | undefined} The value the read recorded, or undefined when it recorded none.
	 */
	public static readTotalExactness(input: object): boolean | undefined {
		return this.isGeneratedList(input) ? this.STORAGE.getStore()?.isTotalCountExact : undefined;
	}

	/**
	 * Records whether the total of a generated GET_LIST read counted every matching row, so the route can say it even when a subscriber drops the field.
	 * @param {object} input - Original GET_LIST input; a direct service call records nothing.
	 * @param {boolean} isTotalCountExact - Whether the total is exact.
	 * @returns {void}
	 */
	public static recordTotalExactness(input: object, isTotalCountExact: boolean): void {
		const entry: IApiControllerGeneratedReadScopeEntry | undefined = this.STORAGE.getStore();

		if (entry && this.isGeneratedList(input)) {
			entry.isTotalCountExact = isTotalCountExact;
		}
	}

	/**
	 * Runs one decorated service call with the final generated-route read predicate.
	 * @template E - Entity type of the read.
	 * @template R - Result of the call.
	 * @param {TApiControllerGeneratedScopeFunctionType} functionType - Function type that claims the predicate.
	 * @param {object} input - Original input of the call.
	 * @param {TApiAuthorizationScopeWhere<E>} where - Mandatory read predicate.
	 * @param {() => Promise<R>} callback - The service call.
	 * @param {boolean} [isSoleRead] - Whether a GET must find at most one row, answering `409` for several.
	 * @returns {Promise<R>} Result of the call.
	 */
	public static run<E extends IApiBaseEntity, R>(functionType: TApiControllerGeneratedScopeFunctionType, input: object, where: TApiAuthorizationScopeWhere<E>, callback: () => Promise<R>, isSoleRead: boolean = false): Promise<R> {
		return this.runWithEntry(functionType, input, where, callback, false, undefined, isSoleRead);
	}

	public static runWriteHydration<E extends IApiBaseEntity, R>(input: object, where: TApiAuthorizationScopeWhere<E>, callback: () => Promise<R>, captureReadProperties?: (properties: TApiFunctionGetProperties<E>) => TApiFunctionGetProperties<E>): Promise<R> {
		return this.runWithEntry(EApiFunctionType.GET, input, where, callback, true, captureReadProperties ? (properties: object): object => captureReadProperties(properties) : undefined);
	}

	private static runWithEntry<E extends IApiBaseEntity, R>(functionType: TApiControllerGeneratedScopeFunctionType, input: object, where: TApiAuthorizationScopeWhere<E>, callback: () => Promise<R>, isWriteHydration: boolean, captureWriteHydrationReadProperties?: (properties: object) => object, isSoleRead: boolean = false): Promise<R> {
		const normalizedWhere: TApiAuthorizationScopeWhere<E> = AuthorizationScopeMergeWhere(undefined, ApiControllerGeneratedSecuritySnapshot.detach(where));

		const entry: IApiControllerGeneratedReadScopeEntry = {
			captureWriteHydrationReadProperties,
			functionType,
			input,
			isClaimed: false,
			isReadMissed: false,
			isSoleRead,
			isWriteHydration,
			isWriteHydrationReadCaptured: false,
			where: normalizedWhere,
		};

		return this.STORAGE.run(entry, async (): Promise<R> => {
			const result: R = await callback();

			if (!entry.isClaimed) {
				throw ErrorException("Generated service function did not claim its mandatory scope");
			}

			if (entry.captureWriteHydrationReadProperties && !entry.isWriteHydrationReadCaptured) {
				throw ErrorException("Write hydration did not capture its read properties");
			}

			return result;
		});
	}
}
