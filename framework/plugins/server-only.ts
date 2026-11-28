import type { BunPlugin } from "bun";
import { relative, resolve } from "node:path";

/** Folders whose code must never reach the browser: procedures and server modules. */
export const SERVER_ONLY = ["app/routes/api", "server"];

/** True for project files under one of the server-only folders (node_modules never count). */
export function isServerOnly(path: string, root = process.cwd()): boolean {
    const file = relative(resolve(root), resolve(path)).replaceAll("\\", "/");
    if (file.startsWith("..") || file.includes("node_modules/")) {
        return false;
    }
    return SERVER_ONLY.some((folder) => file === folder || file.startsWith(`${folder}/`));
}

/**
 * A Bun plugin for browser bundles that stops the build when a server-only file is
 * imported, so a page that imports a procedure or the store by mistake fails loudly
 * instead of shipping server code (and maybe secrets) to every visitor.
 * `import type` is fine: types are erased before bundling and never load the file.
 *
 * The dev server applies it through bunfig.toml. For production, where one build
 * bundles server and browser code together, framework/build.ts checks its output instead.
 */
export function serverOnlyPlugin(root = process.cwd()): BunPlugin {
    return {
        name: "server-only",
        setup(build) {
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
