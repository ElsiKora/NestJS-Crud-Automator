/**
 * Metadata keys of the entity classes the functions of a service handle: the one of `@ApiService`, which a subclass with its own `@ApiService` replaces, and those of the `@ApiFunction*` methods.
 * Internal: only the startup check of the subscribers reads them.
 */
export const API_SERVICE_ENTITIES_METADATA_CONSTANT: {
	readonly FUNCTIONS_METADATA_KEY: string;
	readonly GENERATED_METADATA_KEY: string;
} = {
	FUNCTIONS_METADATA_KEY: "API_SERVICE_FUNCTION_ENTITIES_METADATA_KEY",
	GENERATED_METADATA_KEY: "API_SERVICE_GENERATED_ENTITY_METADATA_KEY",
} as const;
