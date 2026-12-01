// The browser bundle must never contain server-only code.
import { expect, test } from "bun:test";
import { isServerOnly, SERVER_ONLY_ENTRIES, serverOnlyPlugin } from "@numsgil/framework/plugins/server-only";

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

test("the framework's server-only entries are read from its package.json", () => {
    expect(SERVER_ONLY_ENTRIES).toContain("@numsgil/framework/server");
    expect(SERVER_ONLY_ENTRIES).toContain("@numsgil/framework/db");
    expect(SERVER_ONLY_ENTRIES).toContain("@numsgil/framework/testing");
    expect(SERVER_ONLY_ENTRIES).not.toContain("@numsgil/framework/router");
    expect(SERVER_ONLY_ENTRIES).not.toContain("@numsgil/framework/errors");
});

test("a browser module importing a server-only framework entry fails the build, naming the importer", async () => {
    const result = await bundle(
        `import { createRpcServer } from "@numsgil/framework/server"; console.log(createRpcServer);`,
    );
    expect(result.success).toBe(false);
    expect(result.logs.map(String).join("\n")).toContain(
        "app/__guard-entry.ts imports @numsgil/framework/server, which is server-only",
    );
});

test("without the plugin, a browser bundle gets the stub instead of the framework's server code", async () => {
    // Named imports fail to bundle (the stub exports nothing); build.ts rewrites that error.
    const named = await Bun.build({
        entrypoints: [entry],
        files: { [entry]: `import { migrate } from "@numsgil/framework/db"; console.log(migrate);` },
        target: "browser",
        throw: false,
    });
    expect(named.success).toBe(false);
    expect(named.logs.map(String).join("\n")).toContain("browser-stub.ts");
    // A namespace import bundles, with the stub in place of the server code; build.ts
    // fails on the stub in a browser chunk.
    const namespace = await Bun.build({
        entrypoints: [entry],
        files: { [entry]: `import * as db from "@numsgil/framework/db"; console.log(db);` },
        target: "browser",
        throw: false,
    });
    const code = (await Promise.all(namespace.outputs.map((output) => output.text()))).join("\n");
    expect(code).toContain("server-only entry of @numsgil/framework");
    expect(code).not.toContain("_migrations");
});

test("browser entries and type-only imports of server entries are fine", async () => {
    const result = await bundle(
        `import { RpcError } from "@numsgil/framework/errors";
        import type { SessionUser } from "@numsgil/framework/server";
        const user: SessionUser | null = null;
        console.log(RpcError, user);`,
    );
    expect(result.success).toBe(true);
});

test("type-only imports are fine", async () => {
    const result = await bundle(
        `import type { procedures } from "@/server/api.gen.ts"; const keys: (keyof typeof procedures)[] = ["ping"]; console.log(keys);`,
    );
    expect(result.success).toBe(true);
});
