import { SQL } from "bun";
import index from "./app/index.html";
import {
    createAuthRoutes,
    createMcpServer,
    createOAuthServer,
    createRpcServer,
    deleteExpiredSessions,
    withCacheHeaders,
    type AttemptLimiter,
    type OAuthServerOptions,
} from "@numsgil/framework/server";
import { procedures } from "./server/api.gen.ts";
import { createContext, socketGroups } from "./server/procedures.ts";

export interface ServerOptions {
    /** Default: the PORT variable, or 3000. 0 picks a free port (tests). */
    port?: number;
    /** The database procedures receive as `ctx.db`. */
    db: SQL;
    /** Counts failed logins and signups. Default: 10 per username or IP per 15 minutes. */
    limiter?: AttemptLimiter;
    /** OAuth settings tests change: token lifetime, how client metadata documents are fetched. */
    oauth?: Pick<OAuthServerOptions, "accessTokenSeconds" | "fetchClientMetadata" | "trustedClients">;
}

export function startServer(options: ServerOptions) {
    // One RPC instance per server, so it publishes invalidations through that server.
    const rpc = createRpcServer({
        procedures,
        context: (request) => createContext(request, options.db),
        // A session's sockets are closed when it ends, and reconnect without its user.
        socketGroups,
    });
    const auth = createAuthRoutes({
        db: options.db,
        onSessionEnded: (sessionId) => rpc.disconnect(`session:${sessionId}`),
        limiter: options.limiter,
    });
    // Claude signs in here; the consent page is app/routes/oauth/consent/.
    const oauth = createOAuthServer({ db: options.db, ...options.oauth });
    // The procedures with a `tool` option, for MCP clients, as the user who signed them in.
    const mcp = createMcpServer({
        name: "testbed",
        version: "1.0.0",
        instructions: "The user's todo list.",
        procedures,
        authenticate: oauth.authenticate,
        context: (session) => ({
            id: crypto.randomUUID(),
            db: options.db,
            user: session.user,
            sessionId: session.id,
        }),
        invalidate: rpc.invalidate,
    });

    return Bun.serve({
        port: options.port ?? Number(process.env.PORT ?? 3000),
        routes: {
            ...rpc.routes,
            // POST /auth/signup, /auth/login, /auth/logout, /auth/password
            ...auth,
            // Discovery documents, /oauth/authorize, /oauth/token... (see createOAuthServer)
            ...oauth.routes,
            // POST /mcp: the MCP endpoint, behind the OAuth server's tokens.
            ...mcp.routes,
            // Hand-written routes live alongside the procedures.
            "/api/health": () => Response.json({ ok: true }),
            // SPA: every other path serves the app shell.
            "/*": withCacheHeaders(index),
        },
        websocket: rpc.websocket,
        development: process.env.NODE_ENV !== "production" && {
            hmr: true,
            console: true,
        },
    });
}

if (import.meta.main) {
    let db: SQL;
    if (process.env.NODE_ENV !== "production") {
        // Dev: keep app/routes.gen.ts and server/api.gen.ts in sync with app/routes/, and
        // have the database up and migrated before serving. Imported here so production
        // bundles leave the generator and the local Postgres out. `bun --hot` re-runs
        // this file after every change, so only the first run starts them.
        const { generateRoutes, watchRoutes } = await import("@numsgil/framework/routes");
        const { startDevDatabase } = await import("@numsgil/framework/db");
        await generateRoutes();
        const dev = globalThis as {
            stopWatchingRoutes?: () => void;
            devDatabase?: ReturnType<typeof startDevDatabase>;
        };
        dev.stopWatchingRoutes ??= watchRoutes();
        dev.devDatabase ??= startDevDatabase();
        db = (await dev.devDatabase).db;
    } else {
        // Production: the database is the one DATABASE_URL names, migrated at deploy time
        // (`bun run migrate`), never by the server itself.
        const url = process.env.DATABASE_URL;
        if (!url) {
            throw new Error("DATABASE_URL is not set: the production server needs its database.");
        }
        db = new SQL(url);
    }
    const server = startServer({ db });
    console.log(`Listening on ${server.url}`);
    // Once a day. Caught: a failed run left to reject would exit the process.
    Bun.cron("@daily", async () => {
        try {
            await deleteExpiredSessions(db);
        } catch (error) {
            console.error("Deleting expired sessions failed:", error);
        }
    });
}
