import { API_SERVICE_ENTITIES_METADATA_CONSTANT } from "@constant/decorator/api/service-entities.constant";
import { IsEntityConstructor } from "@utility/is/entity/constructor.utility";

/**
 * Records on a service class that one of its methods handles an entity, so startup can tell which services a function subscriber of that entity could observe.
 * The function decorators also run on each call of a generated function, with the service instance as target; only a class declaration records, not a call.
 * @param {unknown} target - Prototype of the service class, as a method decorator receives it.
 * @param {unknown} entity - Entity class the method handles.
 * @returns {void}
 */
export function ApiFunctionDeclareEntity(target: unknown, entity: unknown): void {
	const service: unknown = typeof target === "object" && target !== null && Object.hasOwn(target, "constructor") ? target.constructor : target;

	if (typeof service !== "function" || !IsEntityConstructor(entity)) {
		return;
	}

	const declared: ReadonlyArray<unknown> = (Reflect.getMetadata(API_SERVICE_ENTITIES_METADATA_CONSTANT.FUNCTIONS_METADATA_KEY, service) as ReadonlyArray<unknown> | undefined) ?? [];

	if (!declared.includes(entity)) {
		Reflect.defineMetadata(API_SERVICE_ENTITIES_METADATA_CONSTANT.FUNCTIONS_METADATA_KEY, [...declared, entity], service);
	}
}
