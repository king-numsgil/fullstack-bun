// Who sees and changes what: todo ownership, the admin role, and which invalidations a
// socket hears. Checked over HTTP, over raw WebSockets, and in the browser.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAttemptLimiter } from "@numsgil/framework/auth/limiter.ts";
import { setRole } from "@numsgil/framework/auth/set-role.ts";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/db/testing.ts";
import { decode, encode } from "@numsgil/framework/rpc/codec.ts";
import type { ServerMessage } from "@numsgil/framework/rpc/protocol.ts";
import { startServer } from "../server.ts";
import { logInView, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let alice: TestUser;
let bob: TestUser;
/** An admin. */
let carol: TestUser;
let aliceTodo: { id: number; ownerId: number };
let bobTodo: { id: number; ownerId: number };
const views: Bun.WebView[] = [];
const sockets: WebSocket[] = [];

const url = (path: string) => new URL(path, server.url);

async function call(user: TestUser | null, key: string, input?: unknown): Promise<Response> {
    return fetch(url(`/api/${key.replaceAll(".", "/")}`), {
        method: "POST",
        headers: user ? { Cookie: user.cookie } : {},
        body: input === undefined ? "" : JSON.stringify(input),
    });
}

async function json<T>(response: Promise<Response>): Promise<T> {
    return (await response).json() as Promise<T>;
}

type Result = Extract<ServerMessage, { t: "result" }>;

/** Bun's WebSocket takes options (headers) second; the DOM typings, which win here, only know protocols. */
const BunWebSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => WebSocket;

/** A raw RPC WebSocket as `user` (or a visitor), recording every tag it hears about. */
async function socketAs(user: TestUser | null) {
    const ws = new BunWebSocket(url("/_rpc").href.replace(/^http/, "ws"), {
        headers: user ? { Cookie: user.cookie } : {},
    });
    sockets.push(ws);
    await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
    const heard: string[] = [];
    const waiting = new Map<number, (result: Result) => void>();
    let nextId = 1;
    ws.addEventListener("message", (event) => {
        const message: ServerMessage = JSON.parse(String(event.data));
        if (message.t === "invalidate") {
            heard.push(...message.tags);
        } else {
            waiting.get(message.id)?.(message);
        }
    });
    return {
        heard,
        call(key: string, input?: unknown, live = false): Promise<Result> {
            const id = nextId++;
            return new Promise((resolve) => {
                waiting.set(id, resolve);
                ws.send(
                    JSON.stringify({
                        t: "call",
                        id,
                        key,
                        ...(input === undefined ? {} : { input: encode(input) }),
                        ...(live ? { live: true } : {}),
                    }),
                );
            });
        },
        raw(message: unknown) {
            ws.send(JSON.stringify(message));
        },
    };
}

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, limiter: createAttemptLimiter({ max: 1000 }) });
    [alice, bob, carol] = [await signUp(server.url), await signUp(server.url), await signUp(server.url)];
    expect(await setRole(database.db, carol.username.toUpperCase(), "admin")).toBe(true);
    aliceTodo = await json(call(alice, "todos.add", { title: "alice's" }));
    bobTodo = await json(call(bob, "todos.add", { title: "bob's" }));
});

afterAll(async () => {
    for (const ws of sockets) {
        ws.close();
    }
    for (const view of views) {
        view.close();
    }
    await server.stop(true);
    await database.drop();
});

test("set-role finds users whatever the case, and reports unknown ones", async () => {
    expect(await setRole(database.db, "nobody_here", "admin")).toBe(false);
});

test("users see their own todos, an admin sees every todo, a visitor none", async () => {
    const ids = async (user: TestUser | null) =>
        (await json<{ id: number }[]>(call(user, "todos.list"))).map((todo) => todo.id);
    expect(await ids(alice)).toEqual([aliceTodo.id]);
    expect(await ids(bob)).toEqual([bobTodo.id]);
    expect(await ids(carol)).toEqual([aliceTodo.id, bobTodo.id]);
    expect(await ids(null)).toEqual([]);
});

test("someone else's todo is NOT_FOUND, to read and to change; the owner and an admin may", async () => {
    for (const key of ["todos.get", "todos.toggle"]) {
        const refused = await call(bob, key, { id: aliceTodo.id });
        expect(refused.status).toBe(404);
        expect((await refused.json()).error.code).toBe("NOT_FOUND");
    }
    expect((await call(null, "todos.get", { id: aliceTodo.id })).status).toBe(404);
    expect((await call(alice, "todos.toggle", { id: aliceTodo.id })).status).toBe(200);
    expect((await call(carol, "todos.toggle", { id: aliceTodo.id })).status).toBe(200);
});

test("over the WebSocket too: the same rules, with the socket's user", async () => {
    const socket = await socketAs(bob);
    for (const key of ["todos.get", "todos.toggle"]) {
        const result = await socket.call(key, { id: aliceTodo.id });
        expect(result.ok ? "allowed" : result.error.code).toBe("NOT_FOUND");
    }
    const own = await socket.call("todos.get", { id: bobTodo.id });
    expect(own.ok && decode(own.data)).toMatchObject({ id: bobTodo.id });
});

test("(admin) procedures: visitors get UNAUTHORIZED, users FORBIDDEN, admins the list", async () => {
    expect((await call(null, "users.list")).status).toBe(401);
    expect((await call(bob, "users.list")).status).toBe(403);
    const users = await json<{ username: string; role: string }[]>(call(carol, "users.list"));
    expect(users).toContainEqual(expect.objectContaining({ username: carol.username, role: "admin" }));
    expect(users).toContainEqual(expect.objectContaining({ username: bob.username, role: "user" }));
});

test("a socket only hears the tags of live queries it was allowed to run", async () => {
    const [aliceSocket, bobSocket, adminSocket, visitorSocket] = [
        await socketAs(alice),
        await socketAs(bob),
        await socketAs(carol),
        await socketAs(null),
    ];
    expect((await aliceSocket.call("todos.list", undefined, true)).ok).toBe(true);
    expect((await adminSocket.call("todos.list", undefined, true)).ok).toBe(true);
    expect((await visitorSocket.call("todos.list", undefined, true)).ok).toBe(true);
    // Refused, so not subscribed; and the old way of asking for tags is ignored.
    expect((await bobSocket.call("todos.get", { id: aliceTodo.id }, true)).ok).toBe(false);
    const aliceTags = [`todo:${aliceTodo.id}`, `todos:owner:${aliceTodo.ownerId}`, "todos:all"];
    bobSocket.raw({ t: "sub", tags: aliceTags });
    visitorSocket.raw({ t: "sub", tags: aliceTags });
    // Bob's own list, which Alice's change must not wake.
    expect((await bobSocket.call("todos.list", undefined, true)).ok).toBe(true);
    await Bun.sleep(100);

    expect((await call(alice, "todos.toggle", { id: aliceTodo.id })).status).toBe(200);
    await waitUntil(() => aliceSocket.heard.length > 0 && adminSocket.heard.length > 0);
    expect(aliceSocket.heard).toContain(`todos:owner:${aliceTodo.ownerId}`);
    expect(adminSocket.heard).toContain("todos:all");
    // Give any wrong delivery time to arrive before checking that none did.
    await Bun.sleep(200);
    expect(bobSocket.heard).toEqual([]);
    expect(visitorSocket.heard).toEqual([]);
});

test("a socket stops hearing a tag once it unsubscribes", async () => {
    const socket = await socketAs(bob);
    expect((await socket.call("todos.get", { id: bobTodo.id }, true)).ok).toBe(true);
    socket.raw({ t: "unsub", tags: [`todo:${bobTodo.id}`] });
    await Bun.sleep(100);
    expect((await call(bob, "todos.toggle", { id: bobTodo.id })).status).toBe(200);
    await Bun.sleep(200);
    expect(socket.heard).toEqual([]);
});

async function waitUntil(condition: () => boolean, timeoutMs = 3000): Promise<void> {
    const started = Date.now();
    while (!condition()) {
        if (Date.now() - started > timeoutMs) {
            throw new Error("Timed out");
        }
        await Bun.sleep(25);
    }
}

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

test("the browser knows the role: admins get Manage users and the users page, others neither", async () => {
    const view = new Bun.WebView();
    views.push(view);
    await logInView(view, server.url, carol, "/");
    await waitFor(view, "!!document.querySelector(\"nav a[href='/users']\")");
    await view.click("nav a[href='/users']");
    await waitFor(
        view,
        `[...document.querySelectorAll('#users li')].some((li) => li.textContent.includes(${JSON.stringify(bob.username)}))`,
    );

    await logInView(view, server.url, bob, "/");
    await waitFor(view, `document.querySelector('#whoami')?.textContent === ${JSON.stringify(bob.username)}`);
    expect(await view.evaluate("!!document.querySelector(\"nav a[href='/users']\")")).toBe(false);
    await view.navigate(url("/users").href);
    await waitFor(view, "document.querySelector('#users-error')?.textContent === 'Only admins can manage users.'");
});
