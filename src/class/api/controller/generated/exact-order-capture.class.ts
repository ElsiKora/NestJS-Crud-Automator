import { ErrorException } from "@utility/error/exception.utility";

/**
 * Holds the exact order values a CURSOR window statement read for its microsecond timestamptz order fields.
 * The generated cursor route creates one capture per window and hands it to the built-in getMany through the cursor session;
 * getMany records the database's own text of every returned row, keyed by primary key, from the same statement that read the rows.
 */
export class ApiControllerGeneratedExactOrderCapture {
	public readonly fields: ReadonlyArray<string>;

	private keyOf?: (item: object) => string;

	private values?: ReadonlyMap<string, ReadonlyArray<string>>;

	/**
	 * Creates an empty capture.
	 * @param {ReadonlyArray<string>} fields - Order fields whose exact text the window statement selects, in order.
	 */
	constructor(fields: ReadonlyArray<string>) {
		this.fields = Object.freeze([...fields]);
	}

	/**
	 * Reads the exact text the window statement selected for a returned item.
	 * @param {object} item - Item of the window.
	 * @returns {ReadonlyArray<string>} Exact text of every capture field, in field order.
	 * @throws {Error} When the window did not record its values, or the item is not a row the statement read.
	 */
	public read(item: object): ReadonlyArray<string> {
		if (!this.keyOf || !this.values) {
			throw ErrorException("CURSOR GET_LIST window did not record its exact order values; the route must page through the built-in getMany");
		}

		const values: ReadonlyArray<string> | undefined = this.values.get(this.keyOf(item));

		if (!values) {
			throw ErrorException("CURSOR GET_LIST window returned an item its statement did not read; a function subscriber added a row to the window");
		}

		return values;
	}

	/**
	 * Records the exact text of every row the window statement read.
	 * @param {(item: object) => string} keyOf - Builds the primary key of an item the way the recorded keys were built.
	 * @param {ReadonlyMap<string, ReadonlyArray<string>>} values - Exact text of every capture field, by primary key.
	 * @throws {Error} When the window already recorded its values.
	 */
	public record(keyOf: (item: object) => string, values: ReadonlyMap<string, ReadonlyArray<string>>): void {
		if (this.keyOf || this.values) {
			throw ErrorException("CURSOR GET_LIST window recorded its exact order values twice");
		}

		this.keyOf = keyOf;
		this.values = values;
	}
}
