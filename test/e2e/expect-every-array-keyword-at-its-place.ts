import type { OpenAPIObject } from "@nestjs/swagger";

import { expect } from "vitest";

// Keywords that describe one value, so an array schema states them under `items`.
const ITEM_KEYWORDS: ReadonlySet<string> = new Set<string>(["allOf", "anyOf", "discriminator", "enum", "exclusiveMaximum", "exclusiveMinimum", "format", "maximum", "maxLength", "minimum", "minLength", "multipleOf", "oneOf", "pattern"]);

/**
 * Asserts that no array schema of a document, and no parameter beside its schema, states a keyword that describes one item.
 * @param {OpenAPIObject} openApiDocument - The generated document.
 * @returns {void}
 */
export function expectEveryArrayKeywordAtItsPlace(openApiDocument: OpenAPIObject): void {
	const misplaced: Array<string> = [];
	let arrayCount: number = 0;

	const walk = (value: unknown, path: string): void => {
		if (typeof value !== "object" || value === null) {
			return;
		}

		const record: Record<string, unknown> = value as Record<string, unknown>;
		const isArraySchema: boolean = record.type === "array" && "items" in record;

		if (isArraySchema) {
			arrayCount += 1;
		}

		if (isArraySchema || (typeof record.in === "string" && "schema" in record)) {
			misplaced.push(
				...Object.keys(record)
					.filter((key: string): boolean => ITEM_KEYWORDS.has(key))
					.map((key: string): string => `${path}/${key}`),
			);
		}

		for (const [key, item] of Object.entries(record)) {
			walk(item, `${path}/${key}`);
		}
	};

	walk(openApiDocument, "#");

	expect(arrayCount).toBeGreaterThan(0);
	expect(misplaced).toEqual([]);
}
