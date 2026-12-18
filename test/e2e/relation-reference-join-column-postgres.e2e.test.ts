import "reflect-metadata";

import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";

import { PostgreSqlContainer } from "@testcontainers/postgresql";

import { describeJoinReferenceSuite } from "./relation-reference-join-column";

let container: StartedPostgreSqlContainer | undefined;

describeJoinReferenceSuite("PostgreSQL", {
	createDataSourceOptions: async () => {
		container = await new PostgreSqlContainer("postgres:17-alpine").start();

		return { type: "postgres", url: container.getConnectionUri() };
	},
	stop: async () => {
		await container?.stop();
	},
});
