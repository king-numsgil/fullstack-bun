import { SQL } from "bun";
import index from "./app/index.html";
import { httpStatus, RpcError, toPayload } from "@numsgil/framework/errors";
import {
    createAuthRoutes,
    createOriginCheck,
    createRpcServer,
    deleteExpiredSessions,
    withCacheHeaders,
    type AttemptLimiter,
} from "@numsgil/framework/server";
import { procedures } from "./server/api.gen.ts";
import { files, readUpload } from "./server/files.ts";
import { createContext, socketGroups } from "./server/procedures.ts";
import { storageFromEnv, type Storage } from "./server/storage.ts";
import { trash } from "./server/trash.ts";

export interface ServerOptions {
    /** Default: the PORT variable, or 3000. 0 picks a free port (tests). */
    port?: number;
    /** The database procedures receive as `ctx.db`. */
    db: SQL;
    /** Counts failed logins and signups. Default: 10 per username or IP per 15 minutes. */
    limiter?: AttemptLimiter;
    /**
     * Where uploads go. Default: `storageFromEnv()`, the bucket in dev and production, a
     * folder in tests; null refuses uploads.
     */
    storage?: Storage | null;
}

const isProduction = process.env.NODE_ENV === "production";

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
    const storage = options.storage === undefined ? storageFromEnv() : options.storage;
    const sameOrigin = createOriginCheck();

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
        routes: {
            ...rpc.routes,
            // POST /auth/signup, /auth/login, /auth/logout, /auth/password
            ...auth,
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
