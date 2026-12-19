import type { TTypeOrmColumnMetadata } from "@type/utility/typeorm";
import type { DiscoveryService } from "@nestjs/core";

import { ApiSubscriberDiscoveryService } from "@class/api/subscriber/discovery-service.class";
import { DataSource } from "typeorm";
import { describe, expect, it } from "vitest";

const DATETIME_COLUMN: TTypeOrmColumnMetadata = { type: "datetime" } as TTypeOrmColumnMetadata;

describe("ApiSubscriberDiscoveryService", () => {
	it("makes every SQLite-family data source among the providers hydrate datetime text as UTC at module init, and leaves other data sources as they are", () => {
		const sqlite: DataSource = new DataSource({ database: ":memory:", type: "better-sqlite3" });
		const postgres: DataSource = new DataSource({ type: "postgres" });
		const postgresHydration: unknown = postgres.driver.prepareHydratedValue;
		const discoveryService: DiscoveryService = { getProviders: () => [{ instance: sqlite }, { instance: postgres }, { instance: undefined }] } as unknown as DiscoveryService;

		new ApiSubscriberDiscoveryService(discoveryService).onModuleInit();

		expect(sqlite.driver.prepareHydratedValue("2026-01-01 12:00:07.200100", DATETIME_COLUMN)).toEqual(new Date("2026-01-01T12:00:07.200Z"));
		expect(postgres.driver.prepareHydratedValue).toBe(postgresHydration);
	});
});
