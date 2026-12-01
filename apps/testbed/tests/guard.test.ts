// The browser bundle must never contain server-only code.
import { expect, test } from "bun:test";
import { isServerOnly, serverOnlyPlugin } from "@numsgil/framework/plugins/server-only.ts";

const root = process.cwd();
const entry = `${root}/app/__guard-entry.ts`;

async function bundle(source: string) {
    return Bun.build({
        entrypoints: [entry],
        files: { [entry]: source },
        target: "browser",
        plugins: [serverOnlyPlugin(root)],
        throw: false,
    });
}

test("server-only paths", () => {
    expect(isServerOnly(`${root}/app/routes/api/todos/add.ts`, root)).toBe(true);
    expect(isServerOnly(`${root}/app/routes/api/todos/_store.ts`, root)).toBe(true);
    expect(isServerOnly(`${root}/server/procedures.ts`, root)).toBe(true);
    expect(isServerOnly(`${root}/app/routes/todos/page.tsx`, root)).toBe(false);
    expect(isServerOnly(`${root}/app/rpc.ts`, root)).toBe(false);
    expect(isServerOnly(`${root}/node_modules/some-lib/server/index.js`, root)).toBe(false);
});

test("a browser module importing a procedure fails the build", async () => {
    const result = await bundle(`import ping from "@/app/routes/api/ping.ts"; console.log(ping);`);
    expect(result.success).toBe(false);
    expect(result.logs.map(String).join("\n")).toContain("app/routes/api/ping.ts is server-only");
});

test("a browser module importing server code fails the build", async () => {
    const result = await bundle(`import { createContext } from "@/server/procedures.ts"; console.log(createContext);`);
    expect(result.success).toBe(false);
});

test("type-only imports are fine", async () => {
    const result = await bundle(
        `import type { procedures } from "@/server/api.gen.ts"; const keys: (keyof typeof procedures)[] = ["ping"]; console.log(keys);`,
    );
    expect(result.success).toBe(true);
});
