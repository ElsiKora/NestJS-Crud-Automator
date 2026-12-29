import { API_SERVICE_ENTITIES_METADATA_CONSTANT } from "@constant/decorator/api/service-entities.constant";

/**
 * Lists the entity classes the functions of a service handle, inherited ones included: the nearest `@ApiService`, whose generated functions replace those of a parent class, and every `@ApiFunction*` method.
 * @param {object} service - Service class.
 * @returns {ReadonlyArray<unknown>} The entity classes, none for a class without such functions.
 */
export function ApiFunctionReadDeclaredEntities(service: object): ReadonlyArray<unknown> {
	const generated: unknown = Reflect.getMetadata(API_SERVICE_ENTITIES_METADATA_CONSTANT.GENERATED_METADATA_KEY, service);
	const declared: ReadonlyArray<unknown> = (Reflect.getMetadata(API_SERVICE_ENTITIES_METADATA_CONSTANT.FUNCTIONS_METADATA_KEY, service) as ReadonlyArray<unknown> | undefined) ?? [];

	return generated === undefined ? declared : [generated, ...declared];
}
