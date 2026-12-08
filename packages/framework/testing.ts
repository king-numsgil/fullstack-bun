// `@numsgil/framework/testing`: a database per test file, a fake Discord to log in
// through, sessions written directly (for a production build, which only knows the real
// Discord), access tokens for MCP tests, and the WebSocket wire format for tests that speak
// it directly. Server-only.
export { newDiscordAccount, startFakeDiscord, type FakeDiscord, type FakeDiscordAccount } from "./auth/discord/fake.ts";
export { createSession } from "./auth/sessions.ts";
export { grantAccessToken } from "./auth/oauth/testing.ts";
export { createTestDatabase, prepareTestDatabases, stopTestDatabases, type TestDatabase } from "./db/testing.ts";
export { decode, encode } from "./rpc/codec.ts";
export type { ClientMessage, ServerMessage } from "./rpc/protocol.ts";
