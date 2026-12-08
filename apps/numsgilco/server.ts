import { SQL } from "bun";
import index from "./app/index.html";
import { httpStatus, RpcError, toPayload } from "@numsgil/framework/errors";
import {
    createAuthRoutes,
    createDiscordLogin,
    createMcpServer,
    createOAuthServer,
    createOriginCheck,
    createRpcServer,
    deleteExpiredSessions,
    withCacheHeaders,
    type DiscordLoginOptions,
    type OAuthServerOptions,
} from "@numsgil/framework/server";
import { procedures } from "./server/api.gen.ts";
import { files, readUpload } from "./server/files.ts";
import { FS_INSTRUCTIONS } from "./server/fs/tool.ts";
import { createContext, socketGroups } from "./server/procedures.ts";
import { storageFromEnv, type Storage } from "./server/storage.ts";
import { trash } from "./server/trash.ts";

export interface ServerOptions {
    /** Default: the PORT variable, or 3000. 0 picks a free port (tests). */
    port?: number;
    /** The database procedures receive as `ctx.db`. */
    db: SQL;
    /**
     * The site's public origin ("https://numsgil.co"). Default: PUBLIC_ORIGIN, else each
     * request's own. Required behind a proxy that terminates HTTPS (nginx in production),
     * where the server sees `http://`: the Discord redirect, the OAuth resource URL and
     * the checks that a browser POST comes from the site's own pages all use it.
     */
    origin?: string;
    /** The Discord application people log in through. Default: `discordFromEnv()`. */
    discord?: DiscordApp;
    /** OAuth settings tests change: how client metadata documents are fetched. */
    oauth?: Pick<OAuthServerOptions, "fetchClientMetadata">;
    /**
     * Where uploads go. Default: `storageFromEnv()`, the bucket in dev and production, a
     * folder in tests; null refuses uploads.
     */
    storage?: Storage | null;
}

const isProduction = process.env.NODE_ENV === "production";

/** What the login needs to know of the Discord application (tests: a fake Discord's). */
export type DiscordApp = Pick<DiscordLoginOptions, "clientId" | "clientSecret" | "admins" | "endpoints">;

/**
 * The Discord application from the environment (`.env.local` in dev): DISCORD_CLIENT_ID,
 * DISCORD_CLIENT_SECRET, and DISCORD_USER_ID, the account made admin when it logs in.
 */
export function discordFromEnv(): DiscordApp {
    const clientId = process.env.DISCORD_CLIENT_ID;
    const clientSecret = process.env.DISCORD_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
        throw new Error(
            "DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET are not set: logging in needs the Discord application.",
        );
    }
    const admin = process.env.DISCORD_USER_ID;
    return { clientId, clientSecret, admins: admin ? [admin] : [] };
}

export function startServer(options: ServerOptions) {
    const origin = options.origin ?? (process.env.PUBLIC_ORIGIN || undefined);
    const allowedOrigins = origin ? [origin] : [];
    // One RPC instance per server, so it publishes invalidations through that server.
    const rpc = createRpcServer({
        procedures,
        allowedOrigins,
        context: (request) => createContext(request, options.db),
        // A session's sockets are closed when it ends, and reconnect without its user.
        socketGroups,
    });
    const onSessionEnded = (sessionId: string) => rpc.disconnect(`session:${sessionId}`);
    // Discord is the only way in: the password routes do not exist, logout stays.
    const auth = createAuthRoutes({ db: options.db, onSessionEnded, allowedOrigins, passwords: false });
    const discord = createDiscordLogin({
        db: options.db,
        onSessionEnded,
        origin,
        ...(options.discord ?? discordFromEnv()),
    });
    // Claude signs in here (MCP); the consent page is app/routes/oauth/consent/.
    const oauth = createOAuthServer({ db: options.db, origin, allowedOrigins, ...options.oauth });
    // The filesystem tools (app/routes/api/(authed)/fs/), as the user who signed Claude in.
    const mcp = createMcpServer({
        name: "numsgil.co",
        version: "1.0.0",
        instructions: FS_INSTRUCTIONS,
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
    const storage = options.storage === undefined ? storageFromEnv() : options.storage;
    const sameOrigin = createOriginCheck(allowedOrigins);

    /**
     * POST /uploads/<space id>: a file, the raw bytes as the body, its name in X-File-Name.
     * `?images`: images only (a portrait).
     */
    async function upload(request: Request): Promise<Response> {
        try {
            if (!sameOrigin(request)) {
                throw new RpcError("FORBIDDEN", "Cross-origin upload refused");
            }
            const ctx = await createContext(request, options.db);
            if (!ctx.user) {
                throw new RpcError("UNAUTHORIZED", "Log in to upload");
            }
            if (!storage) {
                throw new RpcError("INTERNAL", "Uploads are not set up on this server (no S3_BUCKET)");
            }
            const { spaceId, bytes, name, imagesOnly } = await readUpload(request);
            return Response.json(
                await files.upload(options.db, storage, ctx.user, spaceId, bytes, name, { imagesOnly }),
            );
        } catch (error) {
            const payload = toPayload(error, !isProduction);
            if (!(error instanceof RpcError)) {
                console.error("Upload failed:", error);
            }
            return Response.json({ error: payload }, { status: httpStatus[payload.code] });
        }
    }

    return Bun.serve({
        port: options.port ?? Number(process.env.PORT ?? 3000),
        // HOST=127.0.0.1 in production: only nginx reaches the server. Default: every interface.
        ...(process.env.HOST ? { hostname: process.env.HOST } : {}),
        routes: {
            ...rpc.routes,
            // POST /auth/logout; GET /auth/discord and /auth/discord/callback
            ...auth,
            ...discord,
            // Discovery documents, /oauth/authorize, /oauth/token... (see createOAuthServer)
            ...oauth.routes,
            // POST /mcp: the MCP endpoint, behind the OAuth server's tokens.
            ...mcp.routes,
            "/api/health": () => Response.json({ ok: true }),
            "/uploads/:spaceId": { POST: upload },
            // A folder's files (tests); the bucket's open at its public domain, so nothing here.
            "/files/*": storage?.route ?? (() => new Response("Not found", { status: 404 })),
            // SPA: every other path serves the app shell.
            "/*": withCacheHeaders(index),
        },
        websocket: rpc.websocket,
        // Above the largest upload, so its own check answers with a message.
        maxRequestBodySize: 16 * 1024 * 1024,
        development: !isProduction && {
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
    const storage = storageFromEnv();
    const server = startServer({ db, storage });
    console.log(`Listening on ${server.url}`);
    // Once a day: expired sessions, notes in the trash past 30 days, then uploads nothing
    // uses (the trash first, so its images can go the same day). Each caught on its own: a
    // failed run left to reject would exit the process, and one failing should not stop the rest.
    Bun.cron("@daily", async () => {
        try {
            await deleteExpiredSessions(db);
        } catch (error) {
            console.error("Deleting expired sessions failed:", error);
        }
        try {
            await trash.purge(db);
        } catch (error) {
            console.error("Emptying the trash failed:", error);
        }
        if (storage) {
            try {
                const removed = await files.sweep(db, storage);
                if (removed.length > 0) {
                    console.log(`Deleted ${removed.length} unused upload(s)`);
                }
            } catch (error) {
                console.error("Sweeping unused uploads failed:", error);
            }
        }
    });
}
