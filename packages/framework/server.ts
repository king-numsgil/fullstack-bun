// `@numsgil/framework/server`: what an app's server code uses. Server-only: a browser
// bundle that imports it gets browser-stub.ts instead, and the build fails.
export { createAuthRoutes, type AuthRoutesOptions } from "./auth/routes.ts";
export { createDiscordLogin, type DiscordEndpoints, type DiscordLoginOptions } from "./auth/discord/login.ts";
export { createAttemptLimiter, type AttemptLimiter, type AttemptLimiterOptions } from "./auth/limiter.ts";
export { isPrivateAddress, type FetchClientMetadata } from "./auth/oauth/clients.ts";
export { listGrants, revokeGrant, type Grant } from "./auth/oauth/grants.ts";
export { createOAuthServer, type OAuthServer, type OAuthServerOptions } from "./auth/oauth/routes.ts";
export {
    deleteExpiredSessions,
    readSession,
    sessionToken,
    SESSION_COOKIE,
    type Session,
    type SessionUser,
} from "./auth/sessions.ts";
export { importedFile } from "./assets.ts";
export { withCacheHeaders } from "./cache.ts";
export {
    createMcpServer,
    createToolRunner,
    type McpCall,
    type McpServerOptions,
    type McpTasksOptions,
    type ToolAnswer,
    type ToolRunnerOptions,
} from "./mcp/server.ts";
export { deleteExpiredTasks, type TaskEvent } from "./mcp/tasks.ts";
export {
    chain,
    createProcedures,
    guard,
    type CallInfo,
    type Guarded,
    type Middleware,
    type MiddlewareArgs,
    type Procedure,
    type ProcedureTree,
    type ProcedureTreeFor,
    type ToolContent,
    type ToolOption,
} from "./rpc/procedure.ts";
export { createOriginCheck } from "./rpc/origin.ts";
export { createRpcServer, type RpcServerOptions } from "./rpc/server.ts";
