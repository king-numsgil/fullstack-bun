// Preloaded by `bun test` (bunfig.toml), once for the whole run.
import { afterAll, beforeAll } from "bun:test";
import { prepareTestDatabases, stopTestDatabases } from "@numsgil/framework/db/testing.ts";

// Postgres is up and the template migrated before any test file runs. The first run on
// a machine also creates the cluster (initdb), which takes several seconds.
beforeAll(() => prepareTestDatabases(), 60_000);
// Stops Postgres after the run, unless it was the dev server's.
afterAll(() => stopTestDatabases());
