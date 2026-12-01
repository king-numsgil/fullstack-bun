// `@numsgil/framework/db`: migrations, the dev server's local database, and roles.
// Server-only: a browser bundle that imports it gets browser-stub.ts instead.
export { setRole } from "./auth/set-role.ts";
export { startDevDatabase, type DevDatabase } from "./db/dev.ts";
export { migrate } from "./db/migrate.ts";
