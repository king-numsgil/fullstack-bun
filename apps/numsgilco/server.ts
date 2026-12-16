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
    createToolRunner,
    deleteExpiredSessions,
    deleteExpiredTasks,
    withCacheHeaders,
    type DiscordLoginOptions,
    type OAuthServerOptions,
} from "@numsgil/framework/server";
import { procedures } from "./server/api.gen.ts";
import type { HostCheck } from "./server/chat/provider.ts";
import { secretsFromEnv, type Secrets } from "./server/chat/secrets.ts";
import { createChatServices } from "./server/chat/services.ts";
import { files, readUpload } from "./server/files.ts";
import { FS_INSTRUCTIONS } from "./server/fs/tool.ts";
import { spaceTag, userRendersTag, userSpacesTag } from "./server/policies.ts";
import { pwaRoutes } from "./server/pwa.ts";
import { createContext, socketGroups, type Services } from "./server/procedures.ts";
import { createRenders } from "./server/renders/jobs.ts";
import { createTams, type Tams } from "./server/renders/tams.ts";
import { spaceId, spaces } from "./server/spaces.ts";
import { storageFromEnv, type Storage } from "./server/storage.ts";
import { trash } from "./server/trash.ts";

export interface ServerOptions {
    /** Default: the PORT variable, or 3000. 0 picks a free port (tests). */
    port?: number;
    /** The database procedures receive as `ctx.db`. */
    db: SQL;
    /** The Discord application people log in through. Default: `discordFromEnv()`. */
    discord?: DiscordApp;
    /** OAuth settings tests change: how client metadata documents are fetched. */
    oauth?: Pick<OAuthServerOptions, "fetchClientMetadata">;
    /**
     * Where uploads go. Default: `storageFromEnv()`, the bucket in dev and production, a
     * folder in tests; null refuses uploads.
     */
    storage?: Storage | null;
    /**
     * Image generation. Default: `createTams()`, Tensor.Art with TAMS_API_KEY (null without
     * one: the tools refuse); none in tests, which give a fake's. Needs storage too.
     */
    tams?: Tams | null;
    /** Between two looks at a TAMS job (default 3 s): tests make it short. */
    tamsPollMs?: number;
    /**
     * The LLM chat. `secrets` default: from CHAT_SECRET (none: provider keys cannot be kept);
     * `checkHost` default: public HTTPS hosts only (tests allow their fake provider).
     */
    chat?: { secrets?: Secrets | null; checkHost?: HostCheck };
}

const isProduction = process.env.NODE_ENV === "production";

/** The CDN file the page fetches to tell its reader offline from this server gone. */
export const HEALTH_PROBE_KEY = "health.txt";

/** The probe's public address on the bucket's domain, or null for storage without one (tests' folders). */
function healthProbe(storage: Storage | null): string | null {
    try {
        const url = storage?.publicUrl(HEALTH_PROBE_KEY);
        return url?.startsWith("https://") || url?.startsWith("http://") ? url : null;
    } catch {
        return null;
    }
}

/** Puts the probe on the bucket if it is not there (each start: a check, rarely a write). */
async function ensureHealthProbe(storage: Storage): Promise<void> {
    if (healthProbe(storage) && !(await storage.stat(HEALTH_PROBE_KEY))) {
        await storage.put(HEALTH_PROBE_KEY, "ok\n", { public: true });
    }
}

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

/**
 * Behind nginx, which terminates HTTPS, PUBLIC_ORIGIN ("https://numsgil.co") is the site's
 * address: the framework reads it for the Discord redirect, the OAuth URLs and every check
 * that a browser request comes from the site's own pages.
 */
export function startServer(options: ServerOptions) {
    const storage = options.storage === undefined ? storageFromEnv() : options.storage;
    // Tests never reach Tensor.Art (bun test loads .env, key included): they pass a fake's.
    const tams = options.tams === undefined ? (process.env.NODE_ENV === "test" ? null : createTams()) : options.tams;
    // Set below, once the RPC server that announces a Gallery's changes exists.
    let invalidate: (tags: readonly string[]) => void = () => {};
    const renders =
        storage && tams
            ? createRenders({
                  db: options.db,
                  storage,
                  tams,
                  pollMs: options.tamsPollMs,
                  onChange: (userId) => invalidate([userRendersTag(userId)]),
              })
            : null;
    // Set below too: the chat streams through the RPC server's pushes.
    let push: (tag: string, data: unknown) => void = () => {};
    // The chat calls the same tools as /mcp, as the chat's user (no grant, no session).
    const toolRunner = createToolRunner({ procedures, invalidate: (tags) => invalidate(tags) });
    const chats = createChatServices({
        db: options.db,
        secrets: options.chat?.secrets === undefined ? secretsFromEnv() : options.chat.secrets,
        checkHost: options.chat?.checkHost,
        push: (tag, data) => push(tag, data),
        invalidate: (tags) => invalidate(tags),
        tools: {
            list: toolRunner.tools.map((tool) => ({
                name: tool.name,
                description: tool.description ?? "",
                inputSchema: tool.inputSchema,
                readOnly: tool.annotations?.readOnlyHint === true,
            })),
            call: (name, user, args) =>
                toolRunner.call(name, { id: crypto.randomUUID(), ...services, user, sessionId: null }, args),
        },
    });
    const services: Services = { db: options.db, storage, renders, chats };
    // One RPC instance per server, so it publishes invalidations through that server.
    const rpc = createRpcServer({
        procedures,
        context: (request) => createContext(request, services),
        // A session's sockets are closed when it ends, and reconnect without its user.
        socketGroups,
    });
    invalidate = rpc.invalidate;
    push = rpc.push;
    const onSessionEnded = (sessionId: string) => rpc.disconnect(`session:${sessionId}`);
    // Discord is the only way in: the password routes do not exist, logout stays.
    const auth = createAuthRoutes({ db: options.db, onSessionEnded, passwords: false });
    const discord = createDiscordLogin({
        db: options.db,
        onSessionEnded,
        ...(options.discord ?? discordFromEnv()),
    });
    // Claude signs in here (MCP); the consent page is app/routes/oauth/consent/.
    const oauth = createOAuthServer({ db: options.db, ...options.oauth });
    // The filesystem tools (app/routes/api/(authed)/fs/), as the user who signed Claude in.
    const mcp = createMcpServer({
        name: "numsgil.co",
        version: "1.0.0",
        instructions: FS_INSTRUCTIONS,
        procedures,
        authenticate: oauth.authenticate,
        context: (session, _request, call) => ({
            id: crypto.randomUUID(),
            ...services,
            user: session.user,
            sessionId: session.id,
            mcp: call,
        }),
        invalidate: rpc.invalidate,
        // Tasks for the tools marked `task` (generate), each the grant's own, kept in
        // mcp_tasks; after a restart, run again as that grant while it lasts.
        tasks: {
            db: options.db,
            owner: (session) => session.id,
            restore: oauth.restoreSession,
            log: (event) => console.log(`MCP_TASK ${JSON.stringify({ ...event, at: new Date().toISOString() })}`),
        },
    });
    // Tasks a previous process left working (a deploy) go on here.
    mcp.resumeTasks().catch((error: unknown) => console.error("Resuming MCP tasks failed:", error));
    // So do the renders it left working, MCP task or not.
    renders?.resume().catch((error: unknown) => console.error("Resuming renders failed:", error));
    // Chat replies it left streaming stop, keeping their text (waiting for approval, they wait on).
    chats.runtime.resume().catch((error: unknown) => console.error("Stopping leftover chat replies failed:", error));
    const sameOrigin = createOriginCheck();
    // Where the page checks that the CDN answers when this server does not (app/connection.ts).
    const probe = healthProbe(storage);
    const health = probe ? { ok: true, probe } : { ok: true };

    /** An app route's failure, answered like a procedure's (an RpcError payload); others logged. */
    function failure(error: unknown, what: string): Response {
        const payload = toPayload(error, !isProduction);
        if (!(error instanceof RpcError)) {
            console.error(`${what} failed:`, error);
        }
        return Response.json({ error: payload }, { status: httpStatus[payload.code] });
    }

    /**
     * POST /uploads/<space id>: a file, the raw bytes as the body, its name in X-File-Name.
     * `?images`: images only (a portrait).
     */
    async function upload(request: Request): Promise<Response> {
        try {
            if (!sameOrigin(request)) {
                throw new RpcError("FORBIDDEN", "Cross-origin upload refused");
            }
            const ctx = await createContext(request, services);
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
            return failure(error, "Upload");
        }
    }

    /**
     * DELETE /delete-space/<space id>, `{ "name": <the space's name, as typed> }`: deletes the
     * space and everything in it (owner only; spaces.remove). A plain route, never a procedure,
     * so only a person in the app can do it: it reads the browser's session cookie, which an
     * MCP client's token never is, and refuses other sites' pages like every POST here.
     */
    async function deleteSpace(request: Bun.BunRequest<"/delete-space/:spaceId">): Promise<Response> {
        try {
            if (!sameOrigin(request)) {
                throw new RpcError("FORBIDDEN", "Cross-origin request refused");
            }
            const ctx = await createContext(request, services);
            if (!ctx.user) {
                throw new RpcError("UNAUTHORIZED", "Log in to delete a space");
            }
            const id = spaceId.safeParse(request.params.spaceId);
            if (!id.success) {
                throw new RpcError("NOT_FOUND", "No such space");
            }
            const body: unknown = await request.json().catch(() => null);
            const name =
                typeof body === "object" && body !== null && "name" in body && typeof body.name === "string"
                    ? body.name
                    : "";
            const removed = await spaces.remove(options.db, storage, ctx.user, id.data, name);
            // Every member's list of spaces, and every page of it still open, refetch.
            rpc.invalidate([spaceTag(removed.id), userSpacesTag(ctx.user.id)]);
            return Response.json(removed);
        } catch (error) {
            return failure(error, "Deleting a space");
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
            "/api/health": () => Response.json(health, { headers: { "cache-control": "no-store" } }),
            // The web app manifest and its icons (installing the app).
            ...pwaRoutes,
            "/uploads/:spaceId": { POST: upload },
            "/delete-space/:spaceId": { DELETE: deleteSpace },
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
    if (storage) {
        ensureHealthProbe(storage).catch((error: unknown) => {
            console.error("Putting the health probe on the bucket failed:", error);
        });
    }
    // Once a day: expired sessions and MCP tasks, notes in the trash past 30 days, then uploads nothing
    // uses (the trash first, so its images can go the same day). Each caught on its own: a
    // failed run left to reject would exit the process, and one failing should not stop the rest.
    Bun.cron("@daily", async () => {
        try {
            await deleteExpiredSessions(db);
        } catch (error) {
            console.error("Deleting expired sessions failed:", error);
        }
        try {
            await deleteExpiredTasks(db);
        } catch (error) {
            console.error("Deleting expired MCP tasks failed:", error);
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
