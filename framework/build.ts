// Ahead-of-time production build: bundles the server and every HTML route it
// imports (with their client JS/CSS) into dist/. Bun's `bun build` CLI does not
// read [serve.static] plugins yet, so plugins are passed through Bun.build here.
//
// Run the output with dist/ as the working directory (`bun run start`): the
// embedded asset manifest uses paths relative to the process cwd, not to server.js.
import { rm } from "node:fs/promises";
import { solidPlugin } from "./plugins/solid.ts";

const outdir = "dist";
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
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [solidPlugin({ dev: false })],
});

if (!result.success) {
    for (const log of result.logs) {
        console.error(log);
    }
    process.exit(1);
}

for (const output of result.outputs) {
    const kb = (output.size / 1024).toFixed(1).padStart(8);
    console.log(`${kb} kB  ${output.kind.padEnd(11)} ${output.path}`);
}
