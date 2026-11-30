import index from "./app/index.html";
import { withCacheHeaders } from "./framework/cache.ts";
import { createRpcServer } from "./framework/rpc/server.ts";
import { procedures } from "./server/api.gen.ts";
import { createContext } from "./server/procedures.ts";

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
    if (process.env.NODE_ENV !== "production") {
        // Dev: keep app/routes.gen.ts and server/api.gen.ts in sync with app/routes/.
        // Imported here so production bundles leave the generator out. `bun --hot`
        // re-runs this file after every change, so only the first run starts a watcher.
        const { generateRoutes } = await import("./framework/routes/generate.ts");
        const { watchRoutes } = await import("./framework/routes/watch.ts");
        await generateRoutes();
        const dev = globalThis as { stopWatchingRoutes?: () => void };
        dev.stopWatchingRoutes ??= watchRoutes();
    }
    const server = startServer();
    console.log(`Listening on ${server.url}`);
}
