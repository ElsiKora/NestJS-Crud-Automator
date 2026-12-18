import "reflect-metadata";

import { describeJoinReferenceSuite } from "./relation-reference-join-column";

describeJoinReferenceSuite("SQLite", {
	createDataSourceOptions: async () => ({ database: ":memory:", type: "better-sqlite3" }),
});
