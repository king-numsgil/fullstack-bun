// Dev: regenerates the route files whenever app/routes/ changes.
import { readdirSync, statSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { generateRoutes } from "./generate.ts";
import { posix, resolveConfig, type RoutesConfig } from "./shared.ts";

/**
 * Regenerates whenever something changes under `app/routes/`, for the dev server.
 * A burst of changes (a save, a folder rename) triggers one run. Errors, such as a
 * misnamed folder, are reported and watching continues, so fixing the file fixes the
 * app. Returns a function that stops watching.
 *
 * Bun 1.4.5's dev server does not watch folders created after it started: a new route
 * appears right away (the generated tree changes), but later edits to files in its
 * folder are only picked up after a restart. When a new folder appears, this logs a
 * warning saying so, once per folder.
 */
export function watchRoutes(config: RoutesConfig = {}, onError: (error: unknown) => void = console.error): () => void {
    const resolved = resolveConfig(config);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: Promise<unknown> = Promise.resolve();

    const knownFolders = new Set<string>([resolved.routesDir]);
    for (const entry of readdirSync(resolved.routesDir, { recursive: true, withFileTypes: true })) {
        if (entry.isDirectory()) {
            knownFolders.add(join(entry.parentPath, entry.name));
        }
    }
    const warned = new Set<string>();
    const warnIfNewFolder = (folder: string) => {
        if (knownFolders.has(folder) || warned.has(folder) || folder.includes(`${join(resolved.routesDir, "api")}`)) {
            return;
        }
        warned.add(folder);
        console.warn(
            `routes: ${posix(relative(resolved.root, folder))}/ was created after the dev server started. ` +
                `Bun's dev server does not watch new folders: restart it for edits there to hot-reload.`,
        );
    };
    const isFolder = (path: string) => {
        try {
            return statSync(path).isDirectory();
        } catch {
            return false;
        }
    };

    const run = () => {
        running = running
            .then(() => generateRoutes(config))
            .then((written) => {
                for (const file of written) {
                    console.log(`routes: regenerated ${posix(relative(resolved.root, file))}`);
                }
            })
            .catch(onError);
    };

    const watcher: FSWatcher = watch(resolved.routesDir, { recursive: true }, (event, file) => {
        if (file && basename(String(file)).startsWith(".")) {
            return;
        }
        if (file) {
            const path = join(resolved.routesDir, String(file));
            // A folder appearing ("rename"), or a file showing up in one that did not
            // exist at startup: either way, Bun's dev server will not watch it.
            warnIfNewFolder(event === "rename" && isFolder(path) ? path : dirname(path));
        }
        clearTimeout(timer);
        timer = setTimeout(run, 50);
    });
    return () => {
        clearTimeout(timer);
        watcher.close();
    };
}
