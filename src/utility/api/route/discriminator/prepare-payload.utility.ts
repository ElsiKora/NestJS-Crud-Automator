import type { TApiRouteDiscriminatedDtoProperties } from "@type/decorator/api/route";

import { DtoFormBodySource } from "@class/utility/dto/form-body-source.class";

/**
 * Removes the discriminator property from a root DTO payload when the config requests it.
 * @param {TApiRouteDiscriminatedDtoProperties} properties - Route-level discriminated DTO config.
 * @param {unknown} payload - Payload selected by the discriminator.
 * @returns {unknown} Original or copied payload used for transformation/serialization.
 */
export function ApiRoutePrepareDiscriminatedDtoPayload(properties: TApiRouteDiscriminatedDtoProperties, payload: unknown): unknown {
	if (properties.discriminator.shouldKeepDiscriminatorProperty !== false || !payload || typeof payload !== "object" || Array.isArray(payload)) {
		return payload;
	}

	const prepared: Record<string, unknown> = Object.fromEntries(
		Object.entries(payload as Record<string, unknown>).filter(([key]: [string, unknown]): boolean => {
			return key !== properties.discriminator.propertyName;
		}),
	);

	DtoFormBodySource.inherit(payload, prepared);

	return prepared;
}
