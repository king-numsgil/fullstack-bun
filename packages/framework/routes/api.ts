// API procedures: reads app/routes/api/ and writes server/api.gen.ts, the procedure tree.
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import {
    generatedHeader,
    importName,
    isPrivate,
    posix,
    RouteGenerationError,
    type Imports,
    type ResolvedConfig,
} from "./shared.ts";

export type ApiEntry =
    | { kind: "procedure"; file: string; /** _middleware.ts files above it, outermost first. */ middleware: string[] }
    | { kind: "namespace"; dir: string; children: Map<string, ApiEntry> };

const API_NAME = /^[A-Za-z0-9_-]+$/;
const API_GROUP = /^\([A-Za-z0-9_-]+\)$/;

/**
 * Reads one API folder into `node`. A (group) folder adds no name, so its contents
 * join `node` itself, and the same namespace can be filled from several groups (a
 * public `todos/list.ts` next to an `(authed)/todos/add.ts`).
 */
export async function scanApi(
    dir: string,
    node: Map<string, ApiEntry>,
    keys: string[],
    middleware: string[],
): Promise<void> {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));

    const middlewareFile = entries.find((entry) => entry.isFile() && /^_middleware\.[jt]s$/.test(entry.name));
    let chain = middleware;
    if (middlewareFile) {
        const file = join(dir, middlewareFile.name);
        const exports = new Bun.Transpiler({ loader: "ts" }).scan(await Bun.file(file).text()).exports;
        if (!exports.includes("default")) {
            throw new RouteGenerationError(`${posix(file)}: a _middleware.ts must \`export default middleware(...)\`.`);
        }
        chain = [...middleware, file];
    }

    for (const entry of entries) {
        if (isPrivate(entry.name)) {
            continue;
        }
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            if (API_GROUP.test(entry.name)) {
                await scanApi(path, node, keys, chain);
                continue;
            }
            if (!API_NAME.test(entry.name)) {
                throw new RouteGenerationError(
                    `${posix(path)}: API folders are plain names (letters, digits, _ and -) or (groups). Procedures take typed input instead of URL params.`,
                );
            }
            let namespace = node.get(entry.name);
            if (namespace?.kind === "procedure") {
                throw new RouteGenerationError(
                    `${posix(path)}: a procedure file (${posix(namespace.file)}) and a folder share the name "${entry.name}".`,
                );
            }
            if (!namespace) {
                namespace = { kind: "namespace", dir: path, children: new Map() };
                node.set(entry.name, namespace);
            }
            await scanApi(path, namespace.children, [...keys, entry.name], chain);
            continue;
        }
        if (!/\.[jt]s$/.test(entry.name) || entry.name.endsWith(".d.ts")) {
            continue;
        }
        const name = entry.name.replace(/\.[jt]s$/, "");
        if (!API_NAME.test(name)) {
            throw new RouteGenerationError(
                `${posix(path)}: procedure file names are plain names (letters, digits, _ and -).`,
            );
        }
        const existing = node.get(name);
        if (existing?.kind === "namespace") {
            throw new RouteGenerationError(
                `${posix(path)}: a procedure file and a folder (${posix(existing.dir)}) share the name "${name}".`,
            );
        }
        if (existing) {
            throw new RouteGenerationError(
                `${posix(path)} and ${posix(existing.file)} both define "${[...keys, name].join(".")}".`,
            );
        }
        node.set(name, { kind: "procedure", file: path, middleware: chain });
    }
}

/** The source of server/api.gen.ts, unformatted. */
export function emitApi(tree: Map<string, ApiEntry>, config: ResolvedConfig): string {
    const imports: Imports = { lines: [], names: new Map(), from: join(config.routesDir, "api") };
    const toAlias = (file: string) => `@/${posix(relative(config.root, file))}`;
    let guarded = false;

    const importOnce = (file: string, suffix: string) => {
        const known = imports.names.has(file);
        const local = importName(imports, file, suffix);
        if (!known) {
            imports.lines.push(`import ${local} from ${JSON.stringify(toAlias(file))};`);
        }
        return local;
    };

    const object = (node: Map<string, ApiEntry>): string => {
        const fields = [...node].map(([name, entry]) => {
            if (entry.kind === "namespace") {
                return `${JSON.stringify(name)}: ${object(entry.children)}`;
            }
            // Innermost middleware wraps first, so the outermost folder's runs first.
            let expression = importOnce(entry.file, "procedure");
            for (const file of [...entry.middleware].reverse()) {
                guarded = true;
                expression = `guard(${importOnce(file, "middleware")}, ${expression})`;
            }
            return `${JSON.stringify(name)}: ${expression}`;
        });
        return `{ ${fields.join(", ")} }`;
    };

    const body = object(tree);
    return [
        generatedHeader(config, join(config.routesDir, "api")),
        guarded
            ? `import { guard, type ProcedureTree } from "@numsgil/framework/rpc/procedure.ts";`
            : `import type { ProcedureTree } from "@numsgil/framework/rpc/procedure.ts";`,
        ...imports.lines,
        "",
        "/**",
        " * Every procedure, by its place in app/routes/api/: `todos.add` is app/routes/api/todos/add.ts.",
        " * guard() puts a procedure behind the _middleware.ts files of its folders, and fails to",
        " * compile if the procedure expects more context than they provide.",
        " */",
        `export const procedures = ${body} satisfies ProcedureTree;`,
        "",
    ].join("\n");
}
