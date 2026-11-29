import { createProcedures } from "@/framework/rpc/procedure.ts";

/** What every procedure handler receives as `ctx`. Auth will live here. */
export interface AppContext {
    /** Per HTTP request, or per WebSocket connection. */
    id: string;
}

/** Builds the context from the HTTP request (for WebSockets: the upgrade request). */
export function createContext(_request: Request): AppContext {
    return { id: crypto.randomUUID() };
}

/**
 * The app's builders: procedure files in app/routes/api/ export a `query` or `mutation`,
 * and `_middleware.ts` files a `middleware`. For a narrower context (a logged-in user),
 * make another set with `createProcedures<ThatContext>()`, and put the procedures that
 * use it below a `_middleware.ts` that provides it.
 */
export const { query, mutation, middleware } = createProcedures<AppContext>();
