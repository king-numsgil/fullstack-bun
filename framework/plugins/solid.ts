import type { BunPlugin } from "bun";
import { transform, transformRefresh } from "@solidjs/compiler";

export interface SolidPluginOptions {
    /**
     * Development output: component and signal names for Solid's dev tools, plus hot
     * reloading. Defaults to on unless NODE_ENV is "production".
     */
    dev?: boolean;
    /**
     * Hot-swap edited components in the browser instead of reloading the page. The
     * edited component (and what it renders) remounts, so its own local signals reset;
     * state in parent components and in modules survives. Defaults to `dev`.
     */
    hot?: boolean;
    /** "dom" for the browser (the default), "ssr" for rendering on the server. */
    generate?: "dom" | "ssr";
    /** Emit the markers a browser build needs to hydrate server-rendered HTML. Off by default. */
    hydratable?: boolean;
}

const HOT_TAIL =
    /if \(import\.meta\.hot\) \{\s*import\.meta\.hot\.accept\(\);\s*(_\$\$refresh)\("vite", import\.meta\.hot, (_REGISTRY)\);\s*\}/;

/**
 * solid-refresh's "vite" mode receives `import.meta.hot` as a value, but Bun only
 * allows `import.meta.hot.<api>(...)` to be called directly. Hand it an adapter
 * whose methods each make that direct call instead.
 */
function adaptRefreshToBun(code: string): string {
    return code.replace(HOT_TAIL, (_match, refresh: string, registry: string) => {
        return [
            "if (import.meta.hot) {",
            `    ${refresh}("vite", {`,
            "        data: import.meta.hot.data,",
            "        accept: (cb) => import.meta.hot.accept(cb),",
            "        invalidate: () => location.reload(),",
            `    }, ${registry});`,
            "}",
        ].join("\n");
    });
}

/**
 * A Bun bundler plugin that compiles Solid 2 JSX/TSX with Solid's native compiler.
 *
 * Bun has no built-in Solid support: without this, it would compile JSX the React
 * way. Only your own `.jsx`/`.tsx` files go through it; packages in node_modules
 * are left alone. The dev server loads it from `bunfig.toml`, and the production
 * build passes it to `Bun.build` (see framework/build.ts).
 *
 * @example
 * await Bun.build({ entrypoints: ["./server.ts"], plugins: [solidPlugin({ dev: false })] });
 */
export function solidPlugin(options: SolidPluginOptions = {}): BunPlugin {
    const dev = options.dev ?? process.env.NODE_ENV !== "production";
    const hot = options.hot ?? dev;
    const generate = options.generate ?? "dom";

    return {
        name: "solid",
        setup(build) {
            build.onLoad({ filter: /\.[jt]sx$/ }, async ({ path }) => {
                if (path.includes("node_modules")) {
                    return undefined;
                }
                const source = await Bun.file(path).text();
                const compiled = transform(source, {
                    filename: path,
                    root: process.cwd(),
                    generate,
                    hydratable: options.hydratable ?? false,
                    dev,
                });
                let code = compiled.code;
                if (hot && generate === "dom") {
                    const refreshed = transformRefresh(code, {
                        filename: path,
                        bundler: "vite",
                        importSource: "solid-js/refresh",
                    });
                    code = adaptRefreshToBun(refreshed.code);
                }
                // The compiler leaves TypeScript syntax in place; let Bun strip it.
                return { contents: code, loader: "ts" };
            });
        },
    };
}

/** The plugin with default options, for `[serve.static] plugins` in bunfig.toml. */
export default solidPlugin();
