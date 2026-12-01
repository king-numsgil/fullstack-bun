// `@numsgil/framework/testing`: a database per test file, and the WebSocket wire format
// for tests that speak it directly. Server-only.
export { createTestDatabase, prepareTestDatabases, stopTestDatabases, type TestDatabase } from "./db/testing.ts";
export { decode, encode } from "./rpc/codec.ts";
export type { ClientMessage, ServerMessage } from "./rpc/protocol.ts";
