import "reflect-metadata";

import { describe, expect, it } from "vitest";

import * as packageRoot from "../../../../../src/index";

class MetadataKeyEntity {
	public id!: string;
}

@packageRoot.ApiFunctionSubscriber({ entity: MetadataKeyEntity })
class MetadataKeyFunctionSubscriber {}

@packageRoot.ApiRouteSubscriber({ entity: MetadataKeyEntity })
class MetadataKeyRouteSubscriber {}

@packageRoot.ApiServiceObservable()
class MetadataKeyObservableService {}

describe("metadata key constants exported from the package root", () => {
	it("exports the subscriber and service bags next to the controller bag", () => {
		expect(packageRoot.SUBSCRIBER_API_DECORATOR_CONSTANT).toEqual({
			FUNCTION_METADATA_KEY: "API_SUBSCRIBER_FUNCTION_METADATA_KEY",
			ROUTE_METADATA_KEY: "API_SUBSCRIBER_ROUTE_METADATA_KEY",
		});
		expect(packageRoot.SERVICE_API_DECORATOR_CONSTANT).toEqual({
			OBSERVABLE_METADATA_KEY: "API_SERVICE_OBSERVABLE_METADATA_KEY",
		});
		expect(packageRoot).toHaveProperty("CONTROLLER_API_DECORATOR_CONSTANT");
	});

	it("keeps the controller startup check key private", () => {
		expect(packageRoot).not.toHaveProperty("CONTROLLER_STARTUP_CHECK_METADATA_KEY");
	});

	it("reads the properties ApiFunctionSubscriber writes with FUNCTION_METADATA_KEY", () => {
		expect(Reflect.getMetadata(packageRoot.SUBSCRIBER_API_DECORATOR_CONSTANT.FUNCTION_METADATA_KEY, MetadataKeyFunctionSubscriber)).toEqual({ entity: MetadataKeyEntity });
	});

	it("reads the properties ApiRouteSubscriber writes with ROUTE_METADATA_KEY", () => {
		expect(Reflect.getMetadata(packageRoot.SUBSCRIBER_API_DECORATOR_CONSTANT.ROUTE_METADATA_KEY, MetadataKeyRouteSubscriber)).toEqual({ entity: MetadataKeyEntity });
	});

	it("reads the flag ApiServiceObservable writes with OBSERVABLE_METADATA_KEY", () => {
		expect(Reflect.getMetadata(packageRoot.SERVICE_API_DECORATOR_CONSTANT.OBSERVABLE_METADATA_KEY, MetadataKeyObservableService)).toBe(true);
	});
});
