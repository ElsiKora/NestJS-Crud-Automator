import type { IApiAuthenticationRequest } from "@interface/api";
import type { IApiAuthorizationRequestMetadata } from "@interface/class/api/authorization";

import { AUTHORIZATION_DECISION_METADATA_CONSTANT } from "@constant/class/authorization";
import { AuthorizationRequestMetadataResolveFromRequest } from "@utility/authorization/request-metadata/resolve-from-request.utility";
import { describe, expect, it } from "vitest";

class RequestMetadataEntity {
	public id?: string;
}

describe("AuthorizationRequestMetadataResolveFromRequest", () => {
	it("returns the exact object the guard attached", () => {
		const requestMetadata: Readonly<IApiAuthorizationRequestMetadata<RequestMetadataEntity>> = Object.freeze({ headers: Object.freeze({ "x-trace-id": "trace-1" }), parameters: Object.freeze({ id: "entity-1" }), time: new Date("2026-12-18T10:00:00.000Z") });
		const authenticationRequest: IApiAuthenticationRequest = { [AUTHORIZATION_DECISION_METADATA_CONSTANT.REQUEST_METADATA_KEY]: requestMetadata } as unknown as IApiAuthenticationRequest;

		expect(AuthorizationRequestMetadataResolveFromRequest<RequestMetadataEntity>(authenticationRequest)).toBe(requestMetadata);
	});

	it("returns undefined when no guard ran on the request, even with a decision or request values present", () => {
		const authenticationRequest: IApiAuthenticationRequest = { authorizationDecision: {}, headers: { "x-trace-id": "trace-1" }, params: { id: "entity-1" } } as unknown as IApiAuthenticationRequest;

		expect(AuthorizationRequestMetadataResolveFromRequest(authenticationRequest)).toBeUndefined();
	});

	it("returns undefined without a request", () => {
		expect(AuthorizationRequestMetadataResolveFromRequest(undefined)).toBeUndefined();
	});

	it("does not read the request through a key other than its own", () => {
		expect(AUTHORIZATION_DECISION_METADATA_CONSTANT.REQUEST_METADATA_KEY).toBe("API_AUTHORIZATION_REQUEST_METADATA");
		expect(AUTHORIZATION_DECISION_METADATA_CONSTANT.REQUEST_METADATA_KEY).not.toBe(AUTHORIZATION_DECISION_METADATA_CONSTANT.REQUEST_KEY);
	});
});
