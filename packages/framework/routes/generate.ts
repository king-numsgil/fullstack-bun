#!/usr/bin/env bun
// File-based routing: turns the app/routes/ folder into two generated, committed files.
//
//   app/routes.gen.ts   the page tree, as route() calls for the router (pages.ts)
//   server/api.gen.ts   the procedure tree, for the RPC server and its type for the client (api.ts)
//
// Run `numsgil-routes` from the app's folder (or `bun run codegen`); the dev server also
// runs it on startup and whenever app/routes/ changes (see watch.ts).
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { emitApi, scanApi, type ApiEntry } from "./api.ts";
import { emitPages, scanPages } from "./pages.ts";
import { posix, resolveConfig, type RoutesConfig } from "./shared.ts";

export { RouteGenerationError, type RoutesConfig } from "./shared.ts";

/** Formats with `bun fmt` and the project's [fmt] settings, so generated files pass `bun fmt --check`. */
function format(code: string, file: string, root: string): string {
    const result = Bun.spawnSync(["bun", "fmt", "--no-script", "--stdin-filepath", file], {
        cwd: root,
        stdin: new TextEncoder().encode(code),
        stdout: "pipe",
        stderr: "pipe",
    });
    if (result.exitCode !== 0) {
        throw new Error(`bun fmt failed on generated ${file}: ${result.stderr.toString()}`);
    }
    return result.stdout.toString();
}

async function writeIfChanged(file: string, code: string): Promise<boolean> {
    const target = Bun.file(file);
    if ((await target.exists()) && (await target.text()) === code) {
        return false;
    }
    await Bun.write(file, code);
    return true;
}

async function exists(dir: string): Promise<boolean> {
    try {
        await readdir(dir);
        return true;
    } catch {
        return false;
    }
}

/**
 * Generates `app/routes.gen.ts` and `server/api.gen.ts` from the `app/routes/` folder.
 * Files are only written when their content changes, so running it again (or from a
 * watcher) costs nothing and never triggers a pointless reload. Resolves with the
 * files it rewrote.
 *
 * Conventions, folder by folder:
 * - `page.tsx`: the page at this folder's URL. Without a layout.tsx, child folders
 *   render inside it, in its `<Outlet />` (which it must render), while it stays on screen.
 * - `layout.tsx`: a shell around the child routes, which replace each other in its
 *   `<Outlet />`; page.tsx is then the child shown at the folder's own URL.
 * - `error.tsx`: what to show when the page fails.
 * - `route.ts`: the page's options: `export const load` and `export const preload`.
 *   Layouts have no route.ts or error.tsx of their own.
 * - `[id]`: a URL param, `[...rest]`: the rest of the URL, `(name)`: a group (no URL part).
 * - `api/`: procedures, one file each, exporting `query()` or `mutation()` as default.
 *   A `_middleware.ts` there runs around every procedure in its folder and below;
 *   `(group)` folders add no name, so they can put middleware around part of a namespace.
 * - Anything starting with `_` is private: helpers, stores, components.
 */
export async function generateRoutes(config: RoutesConfig = {}): Promise<string[]> {
    const resolved = resolveConfig(config);
    const written: string[] = [];

    const pagesRoot = await scanPages(resolved.routesDir, "/", true);
    const pages = format(emitPages(pagesRoot, resolved), resolved.pagesFile, resolved.root);
    if (await writeIfChanged(resolved.pagesFile, pages)) {
        written.push(resolved.pagesFile);
    }

    const apiDir = join(resolved.routesDir, "api");
    const apiTree = new Map<string, ApiEntry>();
    if (await exists(apiDir)) {
        await scanApi(apiDir, apiTree, [], []);
    }
    const api = format(emitApi(apiTree, resolved), resolved.apiFile, resolved.root);
    if (await writeIfChanged(resolved.apiFile, api)) {
        written.push(resolved.apiFile);
    }
    return written;
}

if (import.meta.main) {
    const written = await generateRoutes();
    console.log(
        written.length > 0
            ? `routes: wrote ${written.map((file) => posix(relative(process.cwd(), file))).join(", ")}`
            : "routes: up to date",
    );
}
