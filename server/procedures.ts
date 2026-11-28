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

/** The app's procedure builders: procedure files in app/routes/api/ export one of these. */
export const { query, mutation } = createProcedures<AppContext>();
