#!/usr/bin/env bun
// `bun run dev`: starts the local Postgres, builds the design system, then starts the Panda
// watchers and the hot server, and on Ctrl+C stops them all. Run `numsgil-dev` from the
// app's folder, which needs a `dev:css` script and a server.ts (and may have `design` and
// `dev:design` scripts).
import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { APP_ROOT_VARIABLE } from "./app-root.ts";
import { startLocalPostgres } from "./db/local.ts";

/** A folder's package.json, or null when it has none. */
async function readManifest(dir: string): Promise<object | null> {
    const file = Bun.file(join(dir, "package.json"));
    if (!(await file.exists())) {
        return null;
    }
    const manifest: unknown = await file.json();
    return typeof manifest === "object" && manifest !== null ? manifest : null;
}

/**
 * The workspace's root: the nearest folder above the app whose package.json lists
 * `workspaces`, or the app's own folder outside a workspace. Bun only watches files
 * under the folder it runs in, so the hot server runs there to see every package.
 */
async function workspaceRoot(app: string): Promise<string> {
    for (let dir = dirname(app); dir !== dirname(dir); dir = dirname(dir)) {
        const manifest = await readManifest(dir);
        if (manifest && "workspaces" in manifest) {
            return dir;
        }
    }
    return app;
}

const app = process.cwd();
const root = await workspaceRoot(app);

/**
 * Postgres is started here rather than in server.ts, so it belongs to a process that
 * never hot-reloads; the server finds it running and reuses it. It is detached (see
 * startLocalPostgres), so Ctrl+C reaches only this process and the two watchers, and
 * this process stops Postgres cleanly once they are gone.
 */
const local = await startLocalPostgres();

// The app's watcher scripts: `dev:css` (Panda), and `dev:design` (its design system's
// `panda lib --watch`) when it has one.
const manifest = await readManifest(app);
const scripts: object =
    manifest && "scripts" in manifest && typeof manifest.scripts === "object" && manifest.scripts !== null
        ? manifest.scripts
        : {};
const watchers = ["dev:design", "dev:css"].filter((name) => name in scripts);

// `panda dev` fails at once when the design system's build (git-ignored) is missing, as
// on a fresh checkout, and `dev:design` starts beside it rather than before it. So the
// app's `design` script, when it has one, builds it first (about a second).
if ("design" in scripts) {
    const code = await Bun.spawn([process.execPath, "run", "design"], { stdio: ["inherit", "inherit", "inherit"] })
        .exited;
    if (code !== 0) {
        await local.stop();
        process.exit(code);
    }
}

// The server runs from the workspace root, so it is told where the app is (app-root.ts),
// and given the app's .env files, which Bun would otherwise look for in the root.
const envFiles = [".env", ".env.development", ".env.local"]
    .map((name) => join(app, name))
    .filter((file) => existsSync(file))
    .map((file) => `--env-file=${file}`);
const server = [process.execPath, ...envFiles, "--hot", relative(root, join(app, "server.ts"))];

const children = [
    ...watchers.map((name) => Bun.spawn([process.execPath, "run", name], { stdio: ["inherit", "inherit", "inherit"] })),
    Bun.spawn(server, {
        cwd: root,
        env: { ...process.env, [APP_ROOT_VARIABLE]: app },
        stdio: ["inherit", "inherit", "inherit"],
    }),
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

// Every Ctrl+C waits for the clean shutdown: there is no "press again to give up". On
// Linux one Ctrl+C arrives twice anyway (from the terminal, and forwarded by `bun run`).
process.on("SIGINT", () => void shutDown());
process.on("SIGTERM", () => void shutDown());

// Either watcher exiting takes the rest down, rather than leaving a half-working dev
// server. On Windows this is often how Ctrl+C arrives first: the watchers get it too.
await Promise.race(children.map((child) => child.exited));
await shutDown();
