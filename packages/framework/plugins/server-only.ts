import type { BunPlugin } from "bun";
import { relative, resolve } from "node:path";
import manifest from "../package.json" with { type: "json" };
import { appRoot } from "../app-root.ts";

/** Folders whose code must never reach the browser: procedures and server modules. */
export const SERVER_ONLY = ["app/routes/api", "server"];

const PACKAGE = "@numsgil/framework";

/** The package's entries that browser code may not import: those whose "browser" condition is the stub. */
export const SERVER_ONLY_ENTRIES: string[] = Object.entries(manifest.exports)
    .filter(([, target]) => typeof target === "object" && target.browser === "./browser-stub.ts")
    .map(([subpath]) => `${PACKAGE}${subpath.slice(1)}`);

/** The error for a browser module that imports a server-only entry of the framework. */
export function serverOnlyEntryError(entry: string, importer: string, root = appRoot()): Error {
    const file = relative(root, importer).replaceAll("\\", "/");
    return new Error(
        `${file} imports ${entry}, which is server-only, from browser code. ` +
            `Browser code may use ${PACKAGE}/router, /rpc/client, /rpc/solid, /auth/client, /auth/roles and /errors; ` +
            `use "import type" if you only need types.`,
    );
}

/** True for project files under one of the server-only folders (node_modules never count). */
export function isServerOnly(path: string, root = appRoot()): boolean {
    const file = relative(resolve(root), resolve(path)).replaceAll("\\", "/");
    if (file.startsWith("..") || file.includes("node_modules/")) {
        return false;
    }
    return SERVER_ONLY.some((folder) => file === folder || file.startsWith(`${folder}/`));
}

/**
 * A Bun plugin for browser bundles that stops the build when a server-only file is
 * imported, so a page that imports a procedure or the store by mistake fails loudly
 * instead of shipping server code (and maybe secrets) to every visitor. The same goes for
 * the framework's server-only entries (`@numsgil/framework/server`, `/db`...).
 * `import type` is fine: types are erased before bundling and never load the file.
 *
 * The dev server applies it through bunfig.toml. For production, where one build
 * bundles server and browser code together, build.ts checks its output instead.
 */
export function serverOnlyPlugin(root = appRoot()): BunPlugin {
    return {
        name: "server-only",
        setup(build) {
            build.onResolve({ filter: /^@numsgil\/framework\// }, ({ path, importer }) => {
                if (SERVER_ONLY_ENTRIES.includes(path)) {
                    throw serverOnlyEntryError(path, importer, root);
                }
                return undefined;
            });
            build.onLoad({ filter: /[\\/](app[\\/]routes[\\/]api|server)[\\/]/ }, ({ path }) => {
                if (!isServerOnly(path, root)) {
                    return undefined;
                }
                const file = relative(root, path).replaceAll("\\", "/");
                throw new Error(
                    `${file} is server-only (it lives in ${SERVER_ONLY.join(" or ")}/) but a browser module imports it. ` +
                        `Call it through rpc.api instead, or use "import type" if you only need its types.`,
                );
            });
        },
    };
}

/** The plugin with default options, for `[serve.static] plugins` in bunfig.toml. */
export default serverOnlyPlugin();
