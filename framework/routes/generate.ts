// File-based routing: turns the app/routes/ folder into two generated, committed files.
//
//   app/routes.gen.ts   the page tree, as route() calls for the router
//   server/api.gen.ts   the procedure tree, for the RPC server (and its type for the client)
//
// Run `bun framework/routes/generate.ts` (or `bun run codegen`); the dev server also
// runs it on startup and whenever app/routes/ changes (see watchRoutes).
import { readdirSync, statSync, watch, type FSWatcher } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";

export interface RoutesConfig {
    /** Project root; every other path is relative to it. Defaults to the working directory. */
    root?: string;
    /** Default "app/routes". */
    routesDir?: string;
    /** Default "app/routes.gen.ts". */
    pagesFile?: string;
    /** Default "server/api.gen.ts". */
    apiFile?: string;
}

interface ResolvedConfig {
    root: string;
    routesDir: string;
    pagesFile: string;
    apiFile: string;
}

/** A mistake in the routes folder, explained in terms of the files involved. */
export class RouteGenerationError extends Error {
    override name = "RouteGenerationError";
}

function resolveConfig(config: RoutesConfig = {}): ResolvedConfig {
    const root = resolve(config.root ?? process.cwd());
    return {
        root,
        routesDir: resolve(root, config.routesDir ?? "app/routes"),
        pagesFile: resolve(root, config.pagesFile ?? "app/routes.gen.ts"),
        apiFile: resolve(root, config.apiFile ?? "server/api.gen.ts"),
    };
}

const posix = (path: string) => path.replaceAll("\\", "/");
/** Files and folders starting with "_" (helpers) or "." are not routes. */
const isPrivate = (name: string) => name.startsWith("_") || name.startsWith(".");

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

const ROUTE_EXPORTS = new Set(["load", "preload"]);

interface PageFolder {
    dir: string;
    /** This folder's part of the URL pattern: "todos", ":id", "*", or "" for a (group). */
    segment: string;
    layout?: string;
    page?: string;
    /** Whether page.tsx renders an <Outlet />, which it must if child folders nest inside it. */
    pageRendersOutlet: boolean;
    error?: string;
    /** route.ts, with the names it exports. */
    route?: { file: string; exports: string[] };
    children: PageFolder[];
}

function segmentFor(name: string, dir: string): string {
    const group = /^\((.+)\)$/.exec(name);
    if (group) {
        return "";
    }
    if (/^\[\.\.\.[A-Za-z_][A-Za-z0-9_]*\]$/.test(name)) {
        return "*";
    }
    const param = /^\[([A-Za-z_][A-Za-z0-9_]*)\]$/.exec(name);
    if (param) {
        return `:${param[1]}`;
    }
    if (!/^[A-Za-z0-9_.~-]+$/.test(name)) {
        throw new RouteGenerationError(
            `${dir}: "${name}" is not a valid route folder name. Use letters, digits, - _ . ~, or [param], [...rest], (group).`,
        );
    }
    return name;
}

const findFile = (names: Set<string>, base: string, extensions: string[]) =>
    extensions.map((extension) => `${base}${extension}`).find((file) => names.has(file));

/**
 * Whether a component file uses `Outlet` (or the name it imports it as) outside its
 * imports. It reads the transpiled code, so comments and type-only mentions do not
 * count. It cannot see an outlet rendered by another file's component: render it in
 * the page itself.
 */
function rendersOutlet(source: string): boolean {
    const code = new Bun.Transpiler({ loader: "tsx" }).transformSync(source);
    const names = new Set<string>();
    for (const [, specifiers] of code.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
        for (const specifier of (specifiers ?? "").split(",")) {
            const [imported, local] = specifier.trim().split(/\s+as\s+/);
            if (imported === "Outlet") {
                names.add(local ?? imported);
            }
        }
    }
    const body = code.replace(/^\s*import\b[^;]*;/gm, "");
    // `.Outlet` covers a namespace import (`router.Outlet`).
    return /\.Outlet\b/.test(body) || [...names].some((name) => new RegExp(`\\b${name}\\b`).test(body));
}

async function scanPages(dir: string, segment: string, isRoot: boolean): Promise<PageFolder> {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    const files = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
    const folder: PageFolder = { dir, segment, pageRendersOutlet: false, children: [] };

    const layout = findFile(files, "layout", [".tsx", ".jsx"]);
    const page = findFile(files, "page", [".tsx", ".jsx"]);
    const error = findFile(files, "error", [".tsx", ".jsx"]);
    const routeFile = findFile(files, "route", [".ts", ".js"]);
    if (layout) {
        folder.layout = join(dir, layout);
    }
    if (page) {
        folder.page = join(dir, page);
        folder.pageRendersOutlet = rendersOutlet(await Bun.file(folder.page).text());
    }
    if (error) {
        folder.error = join(dir, error);
    }
    if (routeFile) {
        const file = join(dir, routeFile);
        const exports = new Bun.Transpiler({ loader: "ts" }).scan(await Bun.file(file).text()).exports;
        const unknown = exports.filter((name) => !ROUTE_EXPORTS.has(name));
        if (unknown.length > 0) {
            throw new RouteGenerationError(
                `${file}: route.ts can only export ${[...ROUTE_EXPORTS].join(" and ")}, not ${unknown.join(", ")}.`,
            );
        }
        folder.route = { file, exports };
    }

    for (const entry of entries) {
        if (!entry.isDirectory() || isPrivate(entry.name) || (isRoot && entry.name === "api")) {
            continue;
        }
        const childDir = join(dir, entry.name);
        folder.children.push(await scanPages(childDir, segmentFor(entry.name, childDir), false));
    }
    return folder;
}

/** "" + "todos" → "todos", "users" + ":id" → "users/:id", "/" + "todos" → "/todos"; "" segments vanish. */
function joinSegments(prefix: string, segment: string): string {
    if (segment === "") {
        return prefix;
    }
    if (prefix === "") {
        return segment;
    }
    return prefix.endsWith("/") ? `${prefix}${segment}` : `${prefix}/${segment}`;
}

interface Imports {
    lines: string[];
    names: Map<string, string>;
    from: string;
}

/**
 * A stable import name for a file. Route files are named after their folder and role
 * ("todos/[id]/route.ts" → "todos_id_route"); procedures after their path
 * ("todos/add.ts" → "todos_add_procedure").
 */
function importName(imports: Imports, file: string, suffix: string): string {
    const existing = imports.names.get(file);
    if (existing) {
        return existing;
    }
    const named = suffix === "procedure" ? file.replace(/\.[^.]+$/, "") : join(file, "..");
    const base =
        posix(relative(imports.from, named))
            .replace(/[^A-Za-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "") || "root";
    let name = `${base}_${suffix}`;
    for (let n = 2; [...imports.names.values()].includes(name); n++) {
        name = `${base}_${suffix}${n}`;
    }
    imports.names.set(file, name);
    return name;
}

function specifier(fromFile: string, file: string): string {
    const path = posix(relative(join(fromFile, ".."), file));
    return path.startsWith(".") ? path : `./${path}`;
}

function emitPages(rootFolder: PageFolder, config: ResolvedConfig): string {
    const imports: Imports = { lines: [], names: new Map(), from: config.routesDir };
    const patterns = new Map<string, string>();

    const component = (file: string, isRoot: boolean, role: "layout" | "page") => {
        if (isRoot) {
            // The root route is on every page: bundle it with the app instead of lazy-loading it.
            const name = importName(imports, file, role);
            imports.lines.push(`import ${name} from ${JSON.stringify(specifier(config.pagesFile, file))};`);
            return name;
        }
        return `lazy(() => import(${JSON.stringify(specifier(config.pagesFile, file))}))`;
    };

    const options = (folder: PageFolder) => {
        const parts: string[] = [];
        if (folder.route) {
            const name = importName(imports, folder.route.file, "route");
            imports.lines.push(
                `import * as ${name} from ${JSON.stringify(specifier(config.pagesFile, folder.route.file))};`,
            );
            for (const exported of folder.route.exports) {
                parts.push(`${exported}: ${name}.${exported}`);
            }
        }
        if (folder.error) {
            // Error screens are small and must show without another download.
            const name = importName(imports, folder.error, "error");
            imports.lines.push(`import ${name} from ${JSON.stringify(specifier(config.pagesFile, folder.error))};`);
            parts.push(`error: ${name}`);
        }
        return parts;
    };

    const claim = (pattern: string, file: string) => {
        const key =
            pattern
                .split("/")
                .filter((part) => part !== "")
                .join("/") || "/";
        const previous = patterns.get(key);
        if (previous) {
            throw new RouteGenerationError(
                `${posix(previous)} and ${posix(file)} both match /${key === "/" ? "" : key}.`,
            );
        }
        patterns.set(key, file);
    };

    const routeCall = (fields: string[], children?: string[]) => {
        const all = children ? [...fields, `children: [${children.join(", ")}]`] : fields;
        return `route({ ${all.join(", ")} })`;
    };

    /**
     * The route() calls for a folder. `prefix` carries the URL of parent folders without
     * a route of their own. route.ts and error.tsx always belong to page.tsx.
     * - With layout.tsx: a layout route; page.tsx is its "" child, and child folders
     *   are its other children, replacing the page in the layout's outlet.
     * - With only page.tsx: a page route; child folders nest inside it (`page: true`),
     *   rendering in its outlet while it stays on screen.
     * - With neither: the folder only adds its segment to the routes below.
     */
    function routesFor(folder: PageFolder, prefix: string, absolute: string, isRoot: boolean): string[] {
        const path = joinSegments(prefix, folder.segment);
        const fullPath = joinSegments(absolute, folder.segment);
        // For the types: what the component's and loader's params are checked against.
        const fullPathField = `fullPath: ${JSON.stringify(`/${fullPath.split("/").filter(Boolean).join("/")}`)}`;
        const orphan = folder.route?.file ?? folder.error;
        if (orphan && !folder.page) {
            throw new RouteGenerationError(
                folder.layout
                    ? `${posix(orphan)}: route.ts and error.tsx belong to a page.tsx next to them; a layout has no loader or error screen of its own. Move the data into a page that renders <Outlet />.`
                    : `${posix(orphan)}: route.ts and error.tsx need a page.tsx next to them.`,
            );
        }

        if (folder.layout) {
            const children: string[] = [];
            if (folder.page) {
                claim(fullPath, folder.page);
                children.push(
                    routeCall([
                        `path: ""`,
                        fullPathField,
                        `component: ${component(folder.page, false, "page")}`,
                        ...options(folder),
                    ]),
                );
            }
            for (const child of folder.children) {
                children.push(...routesFor(child, "", fullPath, false));
            }
            if (children.length === 0) {
                throw new RouteGenerationError(
                    `${posix(folder.layout)}: a layout needs a page.tsx or child routes to show.`,
                );
            }
            return [
                routeCall(
                    [
                        `path: ${JSON.stringify(path)}`,
                        fullPathField,
                        `component: ${component(folder.layout, isRoot, "layout")}`,
                    ],
                    children,
                ),
            ];
        }

        if (folder.page) {
            claim(fullPath, folder.page);
            const children = folder.children.flatMap((child) => routesFor(child, "", fullPath, false));
            const fields = [
                `path: ${JSON.stringify(path)}`,
                fullPathField,
                `component: ${component(folder.page, isRoot, "page")}`,
                ...options(folder),
            ];
            if (children.length === 0) {
                return [routeCall(fields)];
            }
            if (!folder.pageRendersOutlet) {
                throw new RouteGenerationError(
                    `${posix(folder.page)}: this page has child routes in its folder but never renders <Outlet />, so they could never show. Render <Outlet /> in the page, or add a layout.tsx if the children should replace the page instead.`,
                );
            }
            return [routeCall([...fields, "page: true"], children)];
        }

        return folder.children.flatMap((child) => routesFor(child, path, fullPath, false));
    }

    const routes = routesFor(rootFolder, "", "/", true);
    const header = `// Generated by framework/routes/generate.ts from ${posix(relative(config.root, config.routesDir))}/. Do not edit:\n// it is rewritten when that folder changes (\`bun run codegen\`, or automatically in dev).\n`;
    return [
        header,
        `import { lazy } from "solid-js";`,
        `import { route } from "@/framework/router/router.tsx";`,
        ...imports.lines,
        "",
        `export const routeTree = [${routes.join(", ")}] as const;`,
        "",
    ].join("\n");
}

// ---------------------------------------------------------------------------
// API procedures
// ---------------------------------------------------------------------------

type ApiEntry =
    | { kind: "procedure"; file: string; /** _middleware.ts files above it, outermost first. */ middleware: string[] }
    | { kind: "namespace"; dir: string; children: Map<string, ApiEntry> };

const API_NAME = /^[A-Za-z0-9_-]+$/;
const API_GROUP = /^\([A-Za-z0-9_-]+\)$/;

/**
 * Reads one API folder into `node`. A (group) folder adds no name, so its contents
 * join `node` itself, and the same namespace can be filled from several groups (a
 * public `todos/list.ts` next to an `(authed)/todos/add.ts`).
 */
async function scanApi(dir: string, node: Map<string, ApiEntry>, keys: string[], middleware: string[]): Promise<void> {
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

function emitApi(tree: Map<string, ApiEntry>, config: ResolvedConfig): string {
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
    const header = `// Generated by framework/routes/generate.ts from ${posix(relative(config.root, join(config.routesDir, "api")))}/. Do not edit:\n// it is rewritten when that folder changes (\`bun run codegen\`, or automatically in dev).\n`;
    return [
        header,
        guarded
            ? `import { guard, type ProcedureTree } from "@/framework/rpc/procedure.ts";`
            : `import type { ProcedureTree } from "@/framework/rpc/procedure.ts";`,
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

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** Formats with `bun fmt` and the project's [fmt] settings, so generated files pass `bun fmt --check`. */
function format(code: string, file: string, root: string): string {
    const result = Bun.spawnSync(["bun", "fmt", "--no-script", "--stdin-filepath", file], {
        cwd: root,
        stdin: new TextEncoder().encode(code),
        stdout: "pipe",
        stderr: "pipe",
    });
    if (result.exitCode !== 0) {
        throw new Error(`bun fmt failed on generated ${file}: ${result.stderr.toString()}`);
    }
    return result.stdout.toString();
}

async function writeIfChanged(file: string, code: string): Promise<boolean> {
    const target = Bun.file(file);
    if ((await target.exists()) && (await target.text()) === code) {
        return false;
    }
    await Bun.write(file, code);
    return true;
}

/**
 * Generates `app/routes.gen.ts` and `server/api.gen.ts` from the `app/routes/` folder.
 * Files are only written when their content changes, so running it again (or from a
 * watcher) costs nothing and never triggers a pointless reload. Resolves with the
 * files it rewrote.
 *
 * Conventions, folder by folder:
 * - `page.tsx`: the page at this folder's URL. Without a layout.tsx, child folders
 *   render inside it, in its `<Outlet />` (which it must render), while it stays on screen.
 * - `layout.tsx`: a shell around the child routes, which replace each other in its
 *   `<Outlet />`; page.tsx is then the child shown at the folder's own URL.
 * - `error.tsx`: what to show when the page fails.
 * - `route.ts`: the page's options: `export const load` and `export const preload`.
 *   Layouts have no route.ts or error.tsx of their own.
 * - `[id]`: a URL param, `[...rest]`: the rest of the URL, `(name)`: a group (no URL part).
 * - `api/`: procedures, one file each, exporting `query()` or `mutation()` as default.
 *   A `_middleware.ts` there runs around every procedure in its folder and below;
 *   `(group)` folders add no name, so they can put middleware around part of a namespace.
 * - Anything starting with `_` is private: helpers, stores, components.
 */
export async function generateRoutes(config: RoutesConfig = {}): Promise<string[]> {
    const resolved = resolveConfig(config);
    const written: string[] = [];

    const pagesRoot = await scanPages(resolved.routesDir, "/", true);
    const pages = format(emitPages(pagesRoot, resolved), resolved.pagesFile, resolved.root);
    if (await writeIfChanged(resolved.pagesFile, pages)) {
        written.push(resolved.pagesFile);
    }

    const apiDir = join(resolved.routesDir, "api");
    const apiTree = new Map<string, ApiEntry>();
    if (await exists(apiDir)) {
        await scanApi(apiDir, apiTree, [], []);
    }
    const api = format(emitApi(apiTree, resolved), resolved.apiFile, resolved.root);
    if (await writeIfChanged(resolved.apiFile, api)) {
        written.push(resolved.apiFile);
    }
    return written;
}

async function exists(dir: string): Promise<boolean> {
    try {
        await readdir(dir);
        return true;
    } catch {
        return false;
    }
}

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

if (import.meta.main) {
    const written = await generateRoutes();
    console.log(
        written.length > 0
            ? `routes: wrote ${written.map((file) => posix(relative(process.cwd(), file))).join(", ")}`
            : "routes: up to date",
    );
}
