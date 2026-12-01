// Pages: reads the app/routes/ folders and writes app/routes.gen.ts, the route() tree.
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

const ROUTE_EXPORTS = new Set(["load", "preload"]);

export interface PageFolder {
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

/** Reads a folder of app/routes/ and everything below it, except api/. */
export async function scanPages(dir: string, segment: string, isRoot: boolean): Promise<PageFolder> {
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

function specifier(fromFile: string, file: string): string {
    const path = posix(relative(join(fromFile, ".."), file));
    return path.startsWith(".") ? path : `./${path}`;
}

/** The source of app/routes.gen.ts, unformatted. */
export function emitPages(rootFolder: PageFolder, config: ResolvedConfig): string {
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
    return [
        generatedHeader(config, config.routesDir),
        `import { lazy } from "solid-js";`,
        `import { route } from "@numsgil/framework/router/router.tsx";`,
        ...imports.lines,
        "",
        `export const routeTree = [${routes.join(", ")}] as const;`,
        "",
    ].join("\n");
}
