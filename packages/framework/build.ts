#!/usr/bin/env bun
// Ahead-of-time production build: bundles the server and every HTML route it
// imports (with their client JS/CSS) into dist/. Bun's `bun build` CLI does not
// read [serve.static] plugins yet, so plugins are passed through Bun.build here.
//
// Run the output with dist/ as the working directory (`bun run start`): the
// embedded asset manifest uses paths relative to the process cwd, not to server.js.
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isServerOnly, serverOnlyEntryError } from "./plugins/server-only.ts";
import { solidPlugin } from "./plugins/solid.ts";
import { generateRoutes } from "./routes/generate.ts";

export interface BuildOptions {
    /** Default "dist". Emptied first. */
    outdir?: string;
    /** Print what was written. Default true. */
    log?: boolean;
}

export interface BuildResult {
    outdir: string;
    outputs: Bun.BuildArtifact[];
    /** Chunks the HTML preloads, as served paths ("/chunk-abc.js"). */
    preloaded: string[];
    /** The browser chunk holding each source module: "app/routes/page.tsx" → "/chunk-abc.js". */
    chunks: Map<string, string>;
}

/** The page shown at "/", whose chunk the HTML preloads so it arrives with the app. */
const HOME_PAGE = "app/routes/page.tsx";

/**
 * Builds the app for production: regenerates the routes, bundles server and browser
 * code, then checks and finishes the output:
 * - fails if any browser chunk contains server-only code (app/routes/api/, server/, or a
 *   server-only entry of the framework such as `@numsgil/framework/server`);
 * - adds `<link rel="modulepreload">` for the "/" page to the HTML, so its code
 *   downloads alongside the app's instead of after it.
 */
export async function buildApp(options: BuildOptions = {}): Promise<BuildResult> {
    const outdir = resolve(options.outdir ?? "dist");
    await generateRoutes();
    await rm(outdir, { recursive: true, force: true });

    const result = await Bun.build({
        entrypoints: ["./server.ts"],
        outdir,
        target: "bun",
        minify: true,
        // Lazy routes (import()) become their own chunks, loaded on first visit.
        splitting: true,
        sourcemap: "linked",
        // Absolute asset URLs: the HTML is served on every SPA route, and a relative
        // "../chunk.js" would resolve against /deep/route and hit the HTML fallback.
        publicPath: "/",
        metafile: true,
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        plugins: [solidPlugin({ dev: false })],
        // Report failures below, where they can be explained.
        throw: false,
    });
    if (!result.success || !result.metafile) {
        // A browser module importing names from a server-only framework entry gets the
        // stub, which exports nothing: say so instead of "No matching export".
        const errors = result.logs.map((log) => {
            const entry = /from\s+"(@numsgil\/framework\/[^"]+)"/.exec(log.position?.lineText ?? "")?.[1];
            return log.message.includes("browser-stub.ts") && entry && log.position
                ? serverOnlyEntryError(entry, log.position.file)
                : log;
        });
        throw new AggregateError(errors, `Build failed:\n  ${errors.map((error) => error.message).join("\n  ")}`);
    }

    // Every output except the server entry is browser code.
    const browserChunks = Object.entries(result.metafile.outputs).filter(
        ([path]) => path.endsWith(".js") && !/(^|[\\/])server\.js$/.test(path),
    );
    const leaks = browserChunks.flatMap(([path, info]) =>
        Object.keys(info.inputs)
            .filter((input) => isServerOnly(input))
            .map((input) => `${input} (in ${path})`),
    );
    if (leaks.length > 0) {
        throw new Error(`Server-only code ended up in the browser bundle:\n  ${leaks.join("\n  ")}`);
    }
    // A browser module that imports a server-only framework entry gets the stub instead
    // (package.json's "browser" condition). Name the importer, as the dev plugin does.
    const isStub = (path: string) => path.replaceAll("\\", "/").endsWith("/browser-stub.ts");
    if (browserChunks.some(([, info]) => Object.keys(info.inputs).some(isStub))) {
        const errors = Object.entries(result.metafile.inputs).flatMap(([importer, info]) =>
            info.imports
                .filter((imported) => isStub(imported.path))
                .map((imported) => serverOnlyEntryError(imported.original ?? imported.path, importer).message),
        );
        throw new Error(`Server-only code ended up in the browser bundle:\n  ${errors.join("\n  ")}`);
    }

    // The chunk holding the "/" page. When the page is lazy, that chunk is not the
    // HTML's own entry script, and the HTML can name it so it downloads in parallel.
    const served = (path: string) => `/${path.replaceAll("\\", "/").split("/").pop()}`;
    const home = browserChunks.find(([, info]) =>
        Object.keys(info.inputs).some((input) => input.replaceAll("\\", "/").endsWith(HOME_PAGE)),
    );
    const htmlFile = join(outdir, "app", "index.html");
    const html = await Bun.file(htmlFile).text();
    const entryScript = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1];
    const preloaded: string[] = [];
    if (home && served(home[0]) !== entryScript) {
        const href = served(home[0]);
        if (!html.includes("</head>")) {
            throw new Error(`${htmlFile} has no </head> to add the "/" page preload to`);
        }
        await Bun.write(
            htmlFile,
            html.replace("</head>", `<link rel="modulepreload" crossorigin href="${href}"></head>`),
        );
        preloaded.push(href);
    }

    const chunks = new Map<string, string>();
    for (const [path, info] of browserChunks) {
        for (const input of Object.keys(info.inputs)) {
            chunks.set(input.replaceAll("\\", "/"), served(path));
        }
    }

    if (options.log ?? true) {
        for (const output of result.outputs) {
            const kb = (output.size / 1024).toFixed(1).padStart(8);
            console.log(`${kb} kB  ${output.kind.padEnd(11)} ${output.path}`);
        }
        console.log(
            preloaded.length > 0 ? `HTML preloads ${preloaded.join(", ")}` : "No page to preload from the HTML",
        );
    }
    return { outdir, outputs: result.outputs, preloaded, chunks };
}

if (import.meta.main) {
    await buildApp();
}
