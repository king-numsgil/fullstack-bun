// Builds the app for production into a temporary folder, runs the built server the way
// `bun run start` does, and checks it in a real browser.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp, type BuildResult } from "@numsgil/framework/build.ts";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/db/testing.ts";
import { logInView, signUp } from "./auth-helpers.ts";

let database: TestDatabase;
let outdir: string;
let build: BuildResult;
let server: Bun.Subprocess;
let base: string;
let view: Bun.WebView;

beforeAll(async () => {
    database = await createTestDatabase();
    outdir = await mkdtemp(join(tmpdir(), "fullstack-bun-prod-"));
    build = await buildApp({ outdir, log: false });
    const port = 4100 + Math.floor(Math.random() * 800);
    base = `http://localhost:${port}`;
    // From inside the build folder, like `bun run start`: the asset manifest is cwd-relative.
    server = Bun.spawn(["bun", "server.js"], {
        cwd: outdir,
        env: { ...process.env, PORT: String(port), NODE_ENV: "production", DATABASE_URL: database.url },
        stdout: "ignore",
        stderr: "inherit",
    });
    for (let attempt = 0; attempt < 100; attempt++) {
        try {
            await fetch(`${base}/api/ping`);
            break;
        } catch {
            await Bun.sleep(50);
        }
    }
    view = new Bun.WebView();
}, 60_000);

afterAll(async () => {
    view?.close();
    server?.kill();
    await server?.exited;
    await rm(outdir, { recursive: true, force: true });
    await database?.drop();
});

async function waitFor(script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

test("the built HTML preloads the / page, and the server serves that version", async () => {
    expect(build.preloaded).toHaveLength(1);
    const href = build.preloaded[0] ?? "";
    const response = await fetch(`${base}/somewhere/deep`);
    const html = await response.text();
    expect(html).toContain(`<link rel="modulepreload" crossorigin href="${href}">`);
    expect(html).toBe(await Bun.file(join(outdir, "app", "index.html")).text());
    expect(response.headers.get("cache-control")).toBe("no-cache");

    // Revalidation still works on the rewritten file.
    const etag = response.headers.get("etag");
    expect(etag).not.toBeNull();
    const again = await fetch(`${base}/`, { headers: { "If-None-Match": etag ?? "" } });
    expect(again.status).toBe(304);
});

test("hashed chunks are cached forever", async () => {
    const response = await fetch(`${base}${build.preloaded[0]}`);
    await response.arrayBuffer();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
});

test("the / page arrives through the preload and renders", async () => {
    await view.navigate(`${base}/`);
    await waitFor("document.querySelector('#counter')?.textContent === 'Clicked 0 times'");
    const scripts = (await view.evaluate(
        "performance.getEntriesByType('resource').map((entry) => new URL(entry.name).pathname)",
    )) as string[];
    expect(scripts).toContain(build.preloaded[0] ?? "");
});

test("once the page has loaded, routes with children download in the background; others wait for intent", async () => {
    const layout = build.chunks.get("app/routes/todos/page.tsx");
    const todoPage = build.chunks.get("app/routes/todos/[id]/page.tsx");
    expect(layout).toBeDefined();
    expect(todoPage).toBeDefined();

    await view.navigate(`${base}/`);
    const requested = "performance.getEntriesByType('resource').map((entry) => new URL(entry.name).pathname)";
    await waitFor(`${requested}.includes(${JSON.stringify(layout)})`);
    expect(await view.evaluate(`${requested}.includes(${JSON.stringify(todoPage)})`)).toBe(false);
});

test("in production the session cookie is Secure", async () => {
    const response = await fetch(`${base}/auth/signup`, {
        method: "POST",
        body: JSON.stringify({
            username: `prod_${crypto.randomUUID().slice(0, 8)}`,
            password: "a long enough password",
        }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Secure");
});

test("procedures, login, live data and deep links work in the built app", async () => {
    const user = await signUp(base);
    const title = `prod ${crypto.randomUUID().slice(0, 6)}`;
    const response = await fetch(`${base}/api/todos/add`, {
        method: "POST",
        headers: { Cookie: user.cookie },
        body: JSON.stringify({ title }),
    });
    const { id } = await response.json();

    await logInView(view, base, user, `/todos/${id}`);
    await waitFor(`document.querySelector('#todo-detail-title')?.textContent === ${JSON.stringify(title)}`);
    await waitFor("document.querySelectorAll('#todos li').length > 0");

    await view.click("#todo-toggle");
    await waitFor("document.querySelector('#todo-toggle')?.textContent === 'Mark as not done'");
});
