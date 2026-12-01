import { afterAll, beforeAll, expect, test } from "bun:test";
import { fromJSON, type SerovalJSON } from "seroval/read";
import { toJSON } from "seroval/write";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/db/testing.ts";
import { startServer } from "../server.ts";
import { joinSessionInView, logInView, signUp, type TestUser } from "./auth-helpers.ts";

const SEROVAL = "application/vnd.seroval+json";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
/** Adding todos needs a login: every mutation below sends this user's cookie. */
let user: TestUser;
const views: Bun.WebView[] = [];

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db });
    user = await signUp(server.url);
});

afterAll(async () => {
    for (const view of views) {
        view.close();
    }
    await server.stop(true);
    await database.drop();
});

const url = (path: string) => new URL(path, server.url);

async function waitFor(view: Bun.WebView, script: string, timeoutMs = 5000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (await view.evaluate(script)) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error(`Timed out waiting for: ${script}`);
}

const listContains = (title: string) =>
    `[...document.querySelectorAll('#todos li')].some((li) => li.textContent === ${JSON.stringify(title)})`;

test("REST defaults to plain JSON: Dates arrive as ISO strings", async () => {
    const response = await fetch(url("/api/todos/add"), {
        method: "POST",
        headers: { Cookie: user.cookie },
        body: JSON.stringify({ title: "json date" }),
    });
    expect(response.headers.get("content-type")).toContain("application/json");
    const todo = await response.json();
    expect(typeof todo.createdAt).toBe("string");
    expect(new Date(todo.createdAt).toISOString()).toBe(todo.createdAt);
});

test("REST speaks seroval on request: Dates survive both ways", async () => {
    const response = await fetch(url("/api/todos/add"), {
        method: "POST",
        headers: { "Content-Type": SEROVAL, Accept: SEROVAL, Cookie: user.cookie },
        body: JSON.stringify(toJSON({ title: "seroval date" })),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(SEROVAL);
    const tree: SerovalJSON = await response.json();
    const todo = fromJSON<{ title: string; createdAt: Date }>(tree);
    expect(todo.title).toBe("seroval date");
    expect(todo.createdAt).toBeInstanceOf(Date);
});

test("REST rejects a malformed seroval body", async () => {
    const response = await fetch(url("/api/todos/add"), {
        method: "POST",
        headers: { "Content-Type": SEROVAL },
        body: JSON.stringify({ t: { nonsense: true }, f: 0, m: [] }),
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_INPUT");
});

test("namespaced query over HTTP GET: /api/todos/list", async () => {
    const response = await fetch(url("/api/todos/list"));
    expect(response.status).toBe(200);
    expect(Array.isArray(await response.json())).toBe(true);
});

test("procedure without namespace: /api/ping", async () => {
    expect(await (await fetch(url("/api/ping"))).json()).toBe("pong");
});

test("mutation over HTTP POST, with validation", async () => {
    const post = (body: string) =>
        fetch(url("/api/todos/add"), { method: "POST", headers: { Cookie: user.cookie }, body });
    const ok = await post(JSON.stringify({ title: "  via http  " }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ title: "via http" });

    const invalid = await post(JSON.stringify({ title: "" }));
    expect(invalid.status).toBe(400);
    const { error } = await invalid.json();
    expect(error.code).toBe("INVALID_INPUT");
    expect(error.issues[0].path).toEqual(["title"]);

    const notJson = await post("{nope");
    expect(notJson.status).toBe(400);
});

test("mutations reject GET; unknown procedures are a JSON 404", async () => {
    const get = await fetch(url("/api/todos/add"));
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");

    const missing = await fetch(url("/api/todos/nope"));
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("NOT_FOUND");

    // Hand-written routes still win over the procedure catch-all.
    expect(await (await fetch(url("/api/health"))).json()).toEqual({ ok: true });
});

test("a REST mutation updates live queries in every open tab", async () => {
    const tabA = new Bun.WebView();
    const tabB = new Bun.WebView();
    views.push(tabA, tabB);
    // Both tabs belong to the user (todos are private); the next test adds from tab A.
    await logInView(tabA, server.url, user, "/todos");
    await joinSessionInView(tabB, server.url, user, "/todos");
    await waitFor(tabA, "!!document.querySelector('#todos')");
    await waitFor(tabB, "!!document.querySelector('#todos')");
    // Let the tabs' subscriptions reach the server before mutating.
    await Bun.sleep(200);

    const title = `rest ${crypto.randomUUID().slice(0, 8)}`;
    await fetch(url("/api/todos/add"), {
        method: "POST",
        headers: { Cookie: user.cookie },
        body: JSON.stringify({ title }),
    });

    await waitFor(tabA, listContains(title));
    await waitFor(tabB, listContains(title));
});

test("a WebSocket mutation from one tab updates the other", async () => {
    const [tabA, tabB] = views;
    if (!tabA || !tabB) {
        throw new Error("previous test did not open the tabs");
    }
    const title = `ws ${crypto.randomUUID().slice(0, 8)}`;
    await tabA.click("#todo-title");
    await tabA.type(title);
    await tabA.click("#todo-add");

    await waitFor(tabA, listContains(title));
    await waitFor(tabB, listContains(title));
    // The input was cleared after the mutation resolved.
    expect(await tabA.evaluate("document.querySelector('#todo-title').value")).toBe("");
});

test("over the WebSocket, Dates arrive as Dates", async () => {
    const [tabA] = views;
    if (!tabA) {
        throw new Error("previous tests did not open the tabs");
    }
    // Every rendered item called createdAt.toISOString(), which a string would not have.
    const stamps = await tabA.evaluate("[...document.querySelectorAll('#todos li')].map((li) => li.dataset.createdAt)");
    expect(Array.isArray(stamps) && stamps.length > 0).toBe(true);
    for (const stamp of stamps as unknown[]) {
        expect(typeof stamp === "string" && !Number.isNaN(Date.parse(stamp))).toBe(true);
    }
});
