#!/usr/bin/env bun
// `bun run dev`: starts the local Postgres, then the Panda watcher and the hot server,
// and on Ctrl+C stops them all. Run `numsgil-dev` from the app's folder, which needs a
// `dev:css` script and a server.ts (and may have a `dev:design` script).
import { startLocalPostgres } from "./db/local.ts";

/**
 * Postgres is started here rather than in server.ts, so it belongs to a process that
 * never hot-reloads; the server finds it running and reuses it. It is detached (see
 * startLocalPostgres), so Ctrl+C reaches only this process and the two watchers, and
 * this process stops Postgres cleanly once they are gone.
 */
const local = await startLocalPostgres();

// The app's watcher scripts: `dev:css` (Panda), and `dev:design` (its design system's
// `panda lib --watch`) when it has one.
const manifest: unknown = await Bun.file("package.json").json();
const scripts: object =
    typeof manifest === "object" &&
    manifest !== null &&
    "scripts" in manifest &&
    typeof manifest.scripts === "object" &&
    manifest.scripts !== null
        ? manifest.scripts
        : {};
const watchers = ["dev:design", "dev:css"].filter((name) => name in scripts);

const children = [
    ...watchers.map((name) => Bun.spawn([process.execPath, "run", name], { stdio: ["inherit", "inherit", "inherit"] })),
    Bun.spawn([process.execPath, "--hot", "server.ts"], { stdio: ["inherit", "inherit", "inherit"] }),
];

let stopping: Promise<never> | undefined;

function shutDown(): Promise<never> {
    stopping ??= stopAll();
    return stopping;
}

async function stopAll(): Promise<never> {
    let code = 0;
    // On Windows the console delivers Ctrl+C to every process attached to it, so the
    // watchers are usually exiting already; kill() covers SIGTERM and a watcher that died.
    for (const child of children) {
        child.kill();
    }
    await Promise.all(children.map((child) => child.exited));
    try {
        await local.stop();
    } catch (error) {
        console.error(error);
        code = 1;
    }
    process.exit(code);
}

let interrupts = 0;
process.on("SIGINT", () => {
    // A second Ctrl+C gives up waiting. Postgres keeps running; the next start reuses it.
    if (++interrupts > 1) {
        process.exit(1);
    }
    void shutDown();
});
process.on("SIGTERM", () => void shutDown());

// Either watcher exiting takes the rest down, rather than leaving a half-working dev
// server. On Windows this is often how Ctrl+C arrives first: the watchers get it too.
await Promise.race(children.map((child) => child.exited));
await shutDown();
