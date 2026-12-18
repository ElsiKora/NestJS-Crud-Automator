/**
 * Marks the route metadata a generated controller route builds, so its OpenAPI document can describe what only a generated route answers, such as the body property a foreign key refusal of a generated write names.
 */
export class ApiControllerGeneratedRouteMetadata {
	private static readonly GENERATED: WeakSet<object> = new WeakSet<object>();

	/**
	 * Tells whether a generated controller route built this metadata.
	 * @param {object} metadata - Route metadata.
	 * @returns {boolean} Whether the metadata is a generated route's.
	 */
	public static isGenerated(metadata: object): boolean {
		return this.GENERATED.has(metadata);
	}

	/**
	 * Marks the metadata of a generated controller route.
	 * @template T - Route metadata type.
	 * @param {T} metadata - Route metadata the generated route built.
	 * @returns {T} The same metadata.
	 */
	public static mark<T extends object>(metadata: T): T {
		this.GENERATED.add(metadata);

		return metadata;
	}
}
