import type { SQL } from "bun";
import { createProcedures, readSession, sessionToken, type McpCall, type SessionUser } from "@numsgil/framework/server";
import type { ChatServices } from "./chat/services.ts";
import type { Renders } from "./renders/jobs.ts";
import type { Storage } from "./storage.ts";

/** What every procedure handler receives as `ctx`. */
export interface AppContext {
    /** Per HTTP request, or per WebSocket connection. */
    id: string;
    /**
     * The database pool. Open a transaction where one is needed (`ctx.db.begin(async (tx) => ...)`)
     * and pass `tx` to helpers; nothing is wrapped in one automatically.
     */
    db: SQL;
    /** The logged-in user, or null. Below an `(authed)` folder, never null (see AuthedContext). */
    user: SessionUser | null;
    /** The session's id, or null: its WebSockets are closed when it ends. */
    sessionId: string | null;
    /** Called as an MCP tool: the call's progress, cancellation and client. Absent over HTTP and sockets. */
    mcp?: McpCall;
    /** Image generation (TAMS) and the stored renders; null when the server has no TAMS key or no storage. */
    renders: Renders | null;
    /** Where stored files are (the bucket); null when the server has none. */
    storage: Storage | null;
    /** The LLM chat: replies streaming, providers' model lists, provider keys. */
    chats: ChatServices;
}

/** The context below `app/routes/api/(authed)/`, whose middleware refuses calls without a user. */
export interface AuthedContext extends AppContext {
    user: SessionUser;
}

/**
 * Builds the context from the HTTP request (for WebSockets: the upgrade request, so a
 * socket keeps the user it opened with until it reconnects).
 */
export async function createContext(request: Request, services: Services): Promise<AppContext> {
    const session = await readSession(services.db, sessionToken(request));
    return { id: crypto.randomUUID(), ...services, user: session?.user ?? null, sessionId: session?.id ?? null };
}

/** What the server gives every context, whoever calls. */
export type Services = Pick<AppContext, "db" | "renders" | "storage" | "chats">;

/**
 * The app's builders: procedure files in app/routes/api/ export a `query` or `mutation`,
 * and `_middleware.ts` files a `middleware`.
 */
export const { query, mutation, middleware } = createProcedures<AppContext>();

/** Builders for procedures below `(authed)/`: `ctx.user` is typed as never null. */
export const authed = createProcedures<AuthedContext>();

/**
 * The groups of a socket: its session's (closed at logout) and its user's (closed when
 * their role changes). For the RPC server's `socketGroups`.
 */
export function socketGroups(ctx: AppContext): string[] {
    return ctx.user && ctx.sessionId ? [`session:${ctx.sessionId}`, `user:${ctx.user.id}`] : [];
}
