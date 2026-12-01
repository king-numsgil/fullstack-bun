// The route generator, on throwaway route folders in a temporary directory.
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateRoutes } from "@numsgil/framework/routes/generate.ts";
import { watchRoutes } from "@numsgil/framework/routes/watch.ts";

const roots: string[] = [];

afterEach(async () => {
    for (const root of roots.splice(0)) {
        await rm(root, { recursive: true, force: true });
    }
});

/** Writes `files` (path → contents) under a fresh project root's app/routes/. */
async function project(files: Record<string, string>): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "fullstack-bun-routes-"));
    roots.push(root);
    for (const [path, contents] of Object.entries(files)) {
        await Bun.write(join(root, "app", "routes", path), contents);
    }
    return root;
}

const component = "export default function Component() { return null; }\n";
const withOutlet = [
    'import { Outlet } from "@numsgil/framework/router/router.tsx";',
    "export default function Component() { return <Outlet />; }",
    "",
].join("\n");
const procedure = 'export default query({ handler: () => "ok" });\n';

const pagesOf = (root: string) => Bun.file(join(root, "app", "routes.gen.ts")).text();
const apiOf = (root: string) => Bun.file(join(root, "server", "api.gen.ts")).text();
/**
 * Generated code with line wrapping undone (whitespace collapsed, trailing commas and
 * the padding inside wrapped parentheses removed), so assertions do not depend on
 * how `bun fmt` happened to wrap it.
 */
const flat = (code: string) =>
    code
        .replace(/\s+/g, " ")
        .replace(/,\s*(?=[}\])])/g, " ")
        .replace(/\(\s+/g, "(")
        .replace(/\s+\)/g, ")")
        .replace(/\s+/g, " ");

test("folders become nested routes; the root layout is static, everything else lazy", async () => {
    const root = await project({
        "layout.tsx": component,
        "page.tsx": component,
        "route.ts": "export const load = () => 1;\n",
        "settings/layout.tsx": withOutlet,
        "settings/page.tsx": component,
        "settings/error.tsx": component,
        "settings/profile/page.tsx": component,
        "todos/page.tsx": withOutlet,
        "todos/route.ts": 'export const load = () => 1;\nexport const preload = "none";\n',
        "todos/[id]/page.tsx": component,
        "todos/[id]/error.tsx": component,
        "[...rest]/page.tsx": component,
        "(marketing)/about/page.tsx": component,
        "_components/Button.tsx": component,
    });
    await generateRoutes({ root });
    const code = flat(await pagesOf(root));

    expect(code).toContain('import root_layout from "./routes/layout.tsx";');
    expect(code).toContain('route({ path: "/", fullPath: "/", component: root_layout, children: [');
    // route.ts and error.tsx next to a layout belong to the page, the layout's "" child.
    expect(code).toContain(
        'route({ path: "", fullPath: "/", component: lazy(() => import("./routes/page.tsx")), load: root_route.load })',
    );
    expect(code).toContain(
        'route({ path: "settings", fullPath: "/settings", component: lazy(() => import("./routes/settings/layout.tsx")), children: [ route({ path: "", fullPath: "/settings", component: lazy(() => import("./routes/settings/page.tsx")), error: settings_error })',
    );
    // Without a layout, child folders nest inside the page itself.
    expect(code).toContain(
        'path: "todos", fullPath: "/todos", component: lazy(() => import("./routes/todos/page.tsx")), load: todos_route.load, preload: todos_route.preload, page: true, children: [',
    );
    // fullPath carries the parents' params, for the types.
    expect(code).toContain(
        'path: ":id", fullPath: "/todos/:id", component: lazy(() => import("./routes/todos/[id]/page.tsx")), error: todos_id_error',
    );
    expect(code).toContain(
        'route({ path: "*", fullPath: "/*", component: lazy(() => import("./routes/[...rest]/page.tsx")) })',
    );
    // A group adds no URL segment; without a layout of its own, its routes join the parent.
    expect(code).toContain(
        'route({ path: "about", fullPath: "/about", component: lazy(() => import("./routes/(marketing)/about/page.tsx")) })',
    );
    expect(code).not.toContain("_components");
});

test("an outlet imported under another name counts", async () => {
    const root = await project({
        "layout.tsx": component,
        "page.tsx": component,
        "spells/page.tsx": [
            'import { Outlet as Modal } from "@numsgil/framework/router/router.tsx";',
            "export default function Spells() { return <Modal />; }",
            "",
        ].join("\n"),
        "spells/[id]/page.tsx": component,
    });
    await generateRoutes({ root });
    expect(flat(await pagesOf(root))).toContain("page: true");
});

test("folders without a layout add their segment to the routes below", async () => {
    const root = await project({
        "layout.tsx": component,
        "users/[name]/page.tsx": component,
        "users/new/page.tsx": component,
    });
    await generateRoutes({ root });
    const code = flat(await pagesOf(root));
    expect(code).toContain(
        'path: "users/:name", fullPath: "/users/:name", component: lazy(() => import("./routes/users/[name]/page.tsx"))',
    );
    expect(code).toContain('path: "users/new", fullPath: "/users/new", component:');
});

test("api/ becomes the procedure tree; private files are skipped", async () => {
    const root = await project({
        "layout.tsx": component,
        "page.tsx": component,
        "api/ping.ts": procedure,
        "api/todos/add.ts": procedure,
        "api/todos/list.ts": procedure,
        "api/todos/_store.ts": "export const store = [];\n",
    });
    await generateRoutes({ root });
    const code = flat(await apiOf(root));
    expect(code).toContain('import todos_add_procedure from "@/app/routes/api/todos/add.ts";');
    expect(code).toContain("ping: ping_procedure, todos: { add: todos_add_procedure, list: todos_list_procedure }");
    expect(code).toContain("satisfies ProcedureTree");
    expect(code).not.toContain("_store");
    // api/ is not a page route.
    expect(await pagesOf(root)).not.toContain("api");
});

test("_middleware.ts guards its folder and below; (groups) add no name", async () => {
    const middleware = "export default middleware(async ({ ctx, next }) => next(ctx));\n";
    const root = await project({
        "layout.tsx": component,
        "page.tsx": component,
        "api/_middleware.ts": middleware,
        "api/ping.ts": procedure,
        "api/todos/list.ts": procedure,
        "api/(authed)/_middleware.ts": middleware,
        "api/(authed)/todos/add.ts": procedure,
        "api/(authed)/admin/_middleware.ts": middleware,
        "api/(authed)/admin/purge.ts": procedure,
    });
    await generateRoutes({ root });
    const code = flat(await apiOf(root));

    expect(code).toContain('import { guard, type ProcedureTree } from "@numsgil/framework/rpc/procedure.ts";');
    expect(code).toContain('import authed_middleware from "@/app/routes/api/(authed)/_middleware.ts";');
    // Outermost folder first: api/, then (authed)/, then admin/.
    expect(code).toContain(
        "admin: { purge: guard(root_middleware, guard(authed_middleware, guard(authed_admin_middleware, authed_admin_purge_procedure))) }",
    );
    expect(code).toContain("ping: guard(root_middleware, ping_procedure)");
    // The group's todos/ and the public todos/ are one namespace, each file behind its own folders.
    expect(code).toContain(
        "todos: { add: guard(root_middleware, guard(authed_middleware, authed_todos_add_procedure)), list: guard(root_middleware, todos_list_procedure) }",
    );
});

test("unchanged output is not rewritten", async () => {
    const root = await project({ "layout.tsx": component, "page.tsx": component });
    expect(await generateRoutes({ root })).toHaveLength(2);
    expect(await generateRoutes({ root })).toEqual([]);
});

test.each([
    [
        "a param folder under api/",
        { "page.tsx": component, "api/todos/[id]/get.ts": procedure },
        "API folders are plain names",
    ],
    [
        "a file and folder with the same API name",
        { "page.tsx": component, "api/todos.ts": procedure, "api/todos/add.ts": procedure },
        'share the name "todos"',
    ],
    [
        "the same procedure in two groups",
        { "page.tsx": component, "api/(a)/todos/add.ts": procedure, "api/(b)/todos/add.ts": procedure },
        'both define "todos.add"',
    ],
    [
        "a _middleware.ts without a default export",
        { "page.tsx": component, "api/_middleware.ts": "export const check = 1;\n", "api/ping.ts": procedure },
        "must `export default middleware(...)`",
    ],
    [
        "an unknown export in route.ts",
        { "page.tsx": component, "route.ts": "export const loader = () => 1;\n" },
        "route.ts can only export load and preload, not loader",
    ],
    [
        "route.ts without a page",
        { "layout.tsx": component, "page.tsx": component, "settings/route.ts": "export const load = () => 1;\n" },
        "need a page.tsx next to them",
    ],
    [
        "route.ts for a layout",
        {
            "layout.tsx": component,
            "page.tsx": component,
            "todos/layout.tsx": withOutlet,
            "todos/route.ts": "export const load = () => 1;\n",
            "todos/[id]/page.tsx": component,
        },
        "a layout has no loader or error screen of its own",
    ],
    [
        "a page with child routes but no outlet",
        {
            "layout.tsx": component,
            "page.tsx": component,
            "todos/page.tsx": component,
            "todos/[id]/page.tsx": component,
        },
        "never renders <Outlet />",
    ],
    [
        "a page whose outlet is only mentioned in a comment",
        {
            "layout.tsx": component,
            "page.tsx": component,
            "todos/page.tsx": `// renders <Outlet /> one day\n${component}`,
            "todos/[id]/page.tsx": component,
        },
        "never renders <Outlet />",
    ],
    [
        "an index group inside a page with children",
        {
            "layout.tsx": component,
            "page.tsx": component,
            "todos/page.tsx": withOutlet,
            "todos/(index)/page.tsx": component,
        },
        "both match /todos",
    ],
    [
        "two routes for one URL",
        { "layout.tsx": component, "(a)/about/page.tsx": component, "(b)/about/page.tsx": component },
        "both match /about",
    ],
    [
        "an invalid folder name",
        { "layout.tsx": component, "a b/page.tsx": component },
        "is not a valid route folder name",
    ],
])("rejects %s", async (_label, files, message) => {
    const root = await project(files);
    await expect(generateRoutes({ root })).rejects.toThrow(message);
});

test("watchRoutes regenerates when a route is added", async () => {
    const root = await project({ "layout.tsx": component, "page.tsx": component });
    await generateRoutes({ root });
    const errors: unknown[] = [];
    const warnings: string[] = [];
    const warn = spyOn(console, "warn").mockImplementation((message: string) => void warnings.push(message));
    const stop = watchRoutes({ root }, (error) => errors.push(error));
    try {
        await Bun.sleep(100);
        await Bun.write(join(root, "app", "routes", "settings", "page.tsx"), component);
        const started = Date.now();
        while (!(await pagesOf(root)).includes("settings") && Date.now() - started < 5000) {
            await Bun.sleep(50);
        }
        expect(await pagesOf(root)).toContain('import("./routes/settings/page.tsx")');
        expect(errors).toEqual([]);
        // The new folder is reported once, as Bun's dev server will not watch it.
        expect(warnings.filter((message) => message.includes("app/routes/settings/ was created"))).toHaveLength(1);
    } finally {
        stop();
        warn.mockRestore();
    }
});
