import { ErrorException } from "@utility/error/exception.utility";

/**
 * Holds the exact order values a CURSOR window statement read for its microsecond timestamptz order fields.
 * The generated cursor route creates one capture per window and hands it to the built-in getMany through the cursor session;
 * getMany records the database's own text of every returned row, in the order of the rows, from the same statement that read the rows.
 * The window reads an item's text by its position: its content cannot name its row, because two rows of one id in one millisecond hold the same `Date`.
 */
export class ApiControllerGeneratedExactOrderCapture {
	public readonly fields: ReadonlyArray<string>;

	private values?: ReadonlyArray<ReadonlyArray<string>>;

	/**
	 * Creates an empty capture.
	 * @param {ReadonlyArray<string>} fields - Order fields whose exact text the window statement selects, in order.
	 */
	constructor(fields: ReadonlyArray<string>) {
		this.fields = Object.freeze([...fields]);
	}

	/**
	 * Checks that the window returned as many items as its statement read, so a position names the row the statement read there.
	 * @param {number} size - Number of items the window returned, overflow row included.
	 * @throws {Error} When the window did not record its values, or a function subscriber added or removed a row.
	 */
	public assertWindow(size: number): void {
		const values: ReadonlyArray<ReadonlyArray<string>> = this.getValues();

		if (size !== values.length) {
			throw ErrorException(`CURSOR GET_LIST window returned ${String(size)} items but its statement read ${String(values.length)}; a function subscriber added or removed a row`);
		}
	}

	/**
	 * Reads the exact text the window statement selected for the item at a position of the window.
	 * @param {number} position - Index of the item among the rows the window statement returned, in statement order.
	 * @param {object} item - The item at that position, whose millisecond values must name the same instants as the text.
	 * @returns {ReadonlyArray<string>} Exact text of every capture field, in field order.
	 * @throws {Error} When the window did not record its values, the statement returned no row at the position, or the item there is another row.
	 */
	public read(position: number, item: object): ReadonlyArray<string> {
		const values: ReadonlyArray<string> | undefined = this.getValues()[position];

		if (!values) {
			throw ErrorException("CURSOR GET_LIST window returned an item its statement did not read; a function subscriber added a row to the window");
		}

		for (const [index, field] of this.fields.entries()) {
			const value: unknown = Reflect.get(item, field);
			const instant: number = Date.parse(values[index] ?? "");

			// A value before the common era keeps its era suffix and fails closed where it must become a cursor, so only a parsable instant is compared.
			if (value instanceof Date && !Number.isNaN(instant) && value.getTime() !== instant) {
				throw ErrorException("CURSOR GET_LIST window returned an item its statement did not read at that position; a function subscriber replaced or moved a row");
			}
		}

		return values;
	}

	/**
	 * Records the exact text of every row the window statement read.
	 * @param {ReadonlyArray<ReadonlyArray<string>>} values - Exact text of every capture field, row by row in statement order.
	 * @throws {Error} When the window already recorded its values.
	 */
	public record(values: ReadonlyArray<ReadonlyArray<string>>): void {
		if (this.values) {
			throw ErrorException("CURSOR GET_LIST window recorded its exact order values twice");
		}

		this.values = Object.freeze([...values]);
	}

	/**
	 * Reads the recorded values of the window.
	 * @returns {ReadonlyArray<ReadonlyArray<string>>} Exact text of every row the window statement read.
	 * @throws {Error} When the window did not record its values.
	 */
	private getValues(): ReadonlyArray<ReadonlyArray<string>> {
		if (!this.values) {
			throw ErrorException("CURSOR GET_LIST window did not record its exact order values; the route must page through the built-in getMany");
		}

		return this.values;
	}
}
