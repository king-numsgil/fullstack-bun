#!/usr/bin/env bun
// Dev: rebuilds the design system whenever its sources change (`bun run watch`, which an
// app's `dev:design` runs). Each rebuild is `bun run lib`: `panda codegen`, then
// `panda lib`, in that order. Two separate watchers (`codegen --watch` beside
// `lib --watch`) would race: a new recipe reaches apps through dist/panda/, and an app
// importing it before codegen wrote styled-system/recipes/<name>.js fails to resolve.
import { watch } from "node:fs";

const root = import.meta.dir;
/** Generated or installed: changes there are the build's own, or nothing to build. */
const IGNORED = /^(styled-system|dist|node_modules)([\\/]|$)/;

let running = false;
let again = false;

async function build(): Promise<void> {
    if (running) {
        again = true;
        return;
    }
    running = true;
    do {
        again = false;
        const code = await Bun.spawn([process.execPath, "run", "lib"], {
            cwd: root,
            stdio: ["inherit", "inherit", "inherit"],
        }).exited;
        if (code !== 0) {
            console.error(`design: the build failed (exit ${code}); waiting for the next change`);
        }
    } while (again);
    running = false;
}

let timer: ReturnType<typeof setTimeout> | undefined;
watch(root, { recursive: true }, (_event, file) => {
    if (!file || IGNORED.test(file) || !/\.(ts|tsx|css|json)$/.test(file) || file === "package.json") {
        return;
    }
    // A save often writes a file more than once: one build per burst.
    clearTimeout(timer);
    timer = setTimeout(() => void build(), 100);
});

await build();
console.log("design: watching for changes");
