import index from "./app/index.html";
import { withCacheHeaders } from "./framework/cache.ts";
import { createRpcServer } from "./framework/rpc/server.ts";
import { createContext, procedures } from "./server/api.ts";

export function startServer(port: number = Number(process.env.PORT ?? 3000)) {
    // One RPC instance per server, so it publishes invalidations through that server.
    const rpc = createRpcServer({ procedures, context: createContext });

    return Bun.serve({
        port,
        routes: {
            ...rpc.routes,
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
    const server = startServer();
    console.log(`Listening on ${server.url}`);
}
