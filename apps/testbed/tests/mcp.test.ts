// The MCP server (createMcpServer), through the official SDK client: the procedures marked
// `tool`, called as the user a token was granted to, with their middleware, validation and
// invalidations. Tokens come from grantAccessToken; the sign-in itself is oauth.test.ts's.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { setRole } from "@numsgil/framework/db";
import {
    createAttemptLimiter,
    createMcpServer,
    createOAuthServer,
    createProcedures,
    type McpCall,
} from "@numsgil/framework/server";
import {
    createTestDatabase,
    encode,
    grantAccessToken,
    type ServerMessage,
    type TestDatabase,
} from "@numsgil/framework/testing";
import * as z from "zod";
import { startServer } from "../server.ts";
import { signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
const clients: Client[] = [];
const sockets: WebSocket[] = [];

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, limiter: createAttemptLimiter({ max: 1000 }) });
});

afterAll(async () => {
    for (const client of clients) {
        await client.close();
    }
    for (const socket of sockets) {
        socket.close();
    }
    await server.stop(true);
    await database.drop();
});

const url = (path: string) => new URL(path, server.url);

async function userId(user: TestUser): Promise<number> {
    const [row] = await database.db<{ id: number }[]>`select id from users where username = ${user.username}`;
    return row?.id ?? 0;
}

/**
 * An MCP client signed in as `user`, connected to /mcp. It speaks protocol 2026-07-28, as
 * Claude does; `legacy` makes it a 2025-era client (`initialize`), the SDK client's default.
 */
async function clientAs(user: TestUser, era: "modern" | "legacy" = "modern"): Promise<Client> {
    const token = await grantAccessToken(database.db, await userId(user), url("/mcp").href);
    const client = new Client(
        { name: "test-client", version: "1.0.0" },
        { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : "legacy" } },
    );
    clients.push(client);
    await client.connect(
        new StreamableHTTPClientTransport(url("/mcp"), {
            requestInit: { headers: { Authorization: `Bearer ${token}` } },
        }),
    );
    return client;
}

/** A tool call's text and whether it is an error. */
async function callTool(client: Client, name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { type: string; text: string }[];
    return { text: content.map((part) => part.text).join(""), isError: result.isError === true };
}

test("the tools are the procedures marked `tool`, with their input as JSON Schema and hints from their kind", async () => {
    const client = await clientAs(await signUp(server.url));
    expect(client.getProtocolEra()).toBe("modern");
    expect(client.getServerVersion()).toMatchObject({ name: "testbed", version: "1.0.0" });
    expect(client.getInstructions()).toBe("The user's todo list.");

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["add_todo", "list_todos", "list_users", "toggle_todo"]);
    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    const add = byName.get("add_todo");
    expect(add?.description).toBe("Adds a todo to the user's list.");
    expect(add?.inputSchema).toMatchObject({
        type: "object",
        properties: { title: { type: "string", minLength: 1, description: "What there is to do" } },
        required: ["title"],
    });
    expect(add?.annotations).toEqual({ readOnlyHint: false, openWorldHint: false });
    expect(byName.get("toggle_todo")?.annotations).toEqual({
        readOnlyHint: false,
        openWorldHint: false,
        idempotentHint: false,
    });
    expect(byName.get("toggle_todo")?.inputSchema.properties).toMatchObject({
        id: { type: "integer", description: "The todo's id" },
    });
    // No input: an empty object.
    expect(byName.get("list_todos")?.inputSchema).toEqual({ type: "object", properties: {} });
    expect(byName.get("list_todos")?.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
});

test("a tool runs as the token's user: their own todos, and others' are not found", async () => {
    const alice = await signUp(server.url);
    const bob = await signUp(server.url);
    const asAlice = await clientAs(alice);
    const asBob = await clientAs(bob);

    const added = await callTool(asAlice, "add_todo", { title: "  Water the plants  " });
    expect(added.isError).toBe(false);
    const match = /^Added todo (\d+): Water the plants$/.exec(added.text);
    expect(match).not.toBeNull();
    const id = Number(match?.[1]);

    // The default text: the result as JSON.
    const mine = JSON.parse((await callTool(asAlice, "list_todos")).text) as { id: number; ownerId: number }[];
    expect(mine.map((todo) => todo.id)).toEqual([id]);
    expect(mine[0]?.ownerId).toBe(await userId(alice));
    expect(JSON.parse((await callTool(asBob, "list_todos")).text)).toEqual([]);

    expect(await callTool(asBob, "toggle_todo", { id })).toMatchObject({ isError: true });
    const toggled = await callTool(asAlice, "toggle_todo", { id });
    expect(toggled.isError).toBe(false);
    expect(JSON.parse(toggled.text)).toMatchObject({ id, done: true });
});

test("refusals and invalid input are tool errors the model can read; an unknown tool is a protocol error", async () => {
    const user = await signUp(server.url);
    const client = await clientAs(user);

    // The (admin) middleware runs for tools too.
    expect(await callTool(client, "list_users")).toEqual({ text: "Admins only", isError: true });
    await setRole(database.db, user.username, "admin");
    const users = await callTool(client, "list_users");
    expect(users.isError).toBe(false);
    expect(JSON.parse(users.text).map((row: { username: string }) => row.username)).toContain(user.username);

    const invalid = await callTool(client, "add_todo", { title: "   " });
    expect(invalid.isError).toBe(true);
    expect(invalid.text.split("\n")[0]).toBe("Invalid input");
    expect(invalid.text).toContain("- title: ");
    const missing = await callTool(client, "toggle_todo", {});
    expect(missing.text).toContain("- id: ");

    await expect(callTool(client, "drop_tables")).rejects.toThrow("Unknown tool: drop_tables");
});

test("a 2025-era client (initialize) gets the same tools, working the same way", async () => {
    const user = await signUp(server.url);
    const client = await clientAs(user, "legacy");
    expect(client.getProtocolEra()).toBe("legacy");
    expect(client.getInstructions()).toBe("The user's todo list.");
    expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual([
        "add_todo",
        "list_todos",
        "list_users",
        "toggle_todo",
    ]);
    expect((await callTool(client, "add_todo", { title: "From 2025" })).text).toMatch(/^Added todo \d+: From 2025$/);
    expect(await callTool(client, "list_users")).toEqual({ text: "Admins only", isError: true });
});

test("without a valid token, /mcp answers the 401 that starts a sign-in", async () => {
    const response = await fetch(url("/mcp"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("resource_metadata=");
});

/** Bun's WebSocket takes options (headers) second; the DOM typings, which win here, only know protocols. */
const BunWebSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => WebSocket;

test("a tool's change reaches the user's open pages: their live queries are invalidated", async () => {
    const user = await signUp(server.url);
    const ws = new BunWebSocket(url("/_rpc").href.replace(/^http/, "ws"), { headers: { Cookie: user.cookie } });
    sockets.push(ws);
    await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
    const heard: string[] = [];
    let listed: () => void = () => {};
    const ready = new Promise<void>((resolve) => (listed = resolve));
    ws.addEventListener("message", (event) => {
        const message: ServerMessage = JSON.parse(String(event.data));
        if (message.t === "invalidate") {
            heard.push(...message.tags);
        } else {
            listed();
        }
    });
    ws.send(JSON.stringify({ t: "call", id: 1, key: "todos.list", input: encode(undefined), live: true }));
    await ready;

    const client = await clientAs(user);
    expect((await callTool(client, "add_todo", { title: "Seen live" })).isError).toBe(false);
    const started = Date.now();
    while (heard.length === 0 && Date.now() - started < 5000) {
        await Bun.sleep(20);
    }
    expect(heard).toContain(`todos:owner:${await userId(user)}`);
});

test("a long call reports progress, outlives Bun's idle timeout between reports, and sees the client hang up", async () => {
    // A server of its own: handlers get the McpCall as their context.
    const { query } = createProcedures<McpCall>();
    const hungUp: string[] = [];
    const mcp = createMcpServer({
        name: "long",
        version: "1",
        procedures: {
            // Progress once, then quiet for longer than Bun's 10 s idle timeout.
            slow: query({
                handler: async (call) => {
                    await call.progress(1, 2, "halfway");
                    await Bun.sleep(12_000);
                    return "done";
                },
                tool: { description: "Waits 12 s after one progress report." },
            }),
            // Waits until the client goes away.
            hang: query({
                handler: async (call) => {
                    await new Promise((resolve) => call.signal.addEventListener("abort", resolve));
                    hungUp.push(String(call.signal.reason));
                    return "gone";
                },
                tool: { description: "Waits until the client cancels or hangs up." },
            }),
        },
        authenticate: async () => ({ session: null }),
        context: (_session, _request, call) => call,
    });
    const longServer = Bun.serve({ port: 0, routes: mcp.routes });
    try {
        const client = new Client(
            { name: "long", version: "1" },
            { versionNegotiation: { mode: { pin: "2026-07-28" } } },
        );
        clients.push(client);
        await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", longServer.url)));

        const seen: string[] = [];
        const slow = await client.callTool(
            { name: "slow", arguments: {} },
            { timeout: 30_000, onprogress: (progress) => seen.push(`${progress.progress}/${progress.total}`) },
        );
        expect(seen).toEqual(["1/2"]);
        expect((slow.content as { text: string }[])[0]?.text).toBe("done");

        const abort = new AbortController();
        setTimeout(() => abort.abort(), 500);
        await client.callTool({ name: "hang", arguments: {} }, { signal: abort.signal }).catch(() => null);
        const started = Date.now();
        while (hungUp.length === 0 && Date.now() - started < 5000) {
            await Bun.sleep(20);
        }
        expect(hungUp).toHaveLength(1);
    } finally {
        await longServer.stop(true);
    }
}, 30_000);

let rpcId = 1;
/**
 * A raw 2026 request to `base`'s /mcp (the SDK client cannot take a task), as `user` (the
 * X-User header the task servers read), declaring tasks or not; its JSON-RPC answer.
 */
async function taskRpc(base: URL, method: string, params: Record<string, unknown>, user: string, withTasks: boolean) {
    const meta = {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": { name: "raw", version: "1" },
        "io.modelcontextprotocol/clientCapabilities": withTasks
            ? { extensions: { "io.modelcontextprotocol/tasks": {} } }
            : {},
    };
    // The 2026 transport repeats the target in a header: the tool's name, or the task's id.
    const name = typeof params.name === "string" ? params.name : params.taskId;
    const response = await fetch(new URL("/mcp", base), {
        method: "POST",
        headers: {
            accept: "application/json, text/event-stream",
            "content-type": "application/json",
            "mcp-method": method,
            "mcp-protocol-version": "2026-07-28",
            "x-user": user,
            ...(typeof name === "string" ? { "mcp-name": name } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params: { ...params, _meta: meta } }),
    });
    return (await response.json()) as {
        result?: { resultType?: string; taskId?: string; status?: string; statusMessage?: string; result?: unknown };
        error?: { message: string };
    };
}

test("tasks: a client that declares them gets a task it polls to the result, others the answer; owners only", async () => {
    // A server of its own: the session is the X-User header, handlers get the McpCall.
    const { query } = createProcedures<McpCall>();
    const events: string[] = [];
    let aborted = "";
    const mcp = createMcpServer({
        name: "tasks",
        version: "1",
        procedures: {
            slow: query({
                handler: async (call) => {
                    await call.progress(1, 2, "Halfway");
                    await Bun.sleep(600);
                    if (call.signal.aborted) aborted = String(call.signal.reason);
                    return `done (${call.taskId ? "task" : "plain"})`;
                },
                tool: { description: "Takes 0.6 s; a task when the client can take one.", task: true },
            }),
        },
        authenticate: async (request) => ({ session: request.headers.get("x-user") ?? "nobody" }),
        context: (_session, _request, call) => call,
        tasks: {
            db: database.db,
            owner: (session) => session,
            pollIntervalMs: 100,
            log: (event) => events.push(event.event),
        },
    });
    const tasksServer = Bun.serve({ port: 0, routes: mcp.routes });
    const rpc = (method: string, params: Record<string, unknown>, user = "ann", withTasks = true) =>
        taskRpc(tasksServer.url, method, params, user, withTasks);
    try {
        // Advertised to every client.
        const client = new Client({ name: "t", version: "1" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
        clients.push(client);
        await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", tasksServer.url)));
        expect(client.getServerCapabilities()?.extensions).toEqual({ "io.modelcontextprotocol/tasks": {} });

        // Not declared: the plain answer.
        const plain = await rpc("tools/call", { name: "slow", arguments: {} }, "ann", false);
        expect(plain.result?.resultType).toBe("complete");
        expect(JSON.stringify(plain.result)).toContain("done (plain)");

        // Declared: a task at once, polled to its result.
        const created = await rpc("tools/call", { name: "slow", arguments: {} });
        expect(created.result).toMatchObject({ resultType: "task", status: "working" });
        const taskId = created.result?.taskId ?? "";
        expect((await rpc("tasks/get", { taskId })).result).toMatchObject({
            status: "working",
            statusMessage: "Halfway",
        });
        // Someone else's task is unknown to them.
        expect((await rpc("tasks/get", { taskId }, "bob")).error?.message).toContain("No task");
        await Bun.sleep(800);
        const done = await rpc("tasks/get", { taskId });
        expect(done.result).toMatchObject({
            status: "completed",
            result: { content: [{ type: "text", text: "done (task)" }] },
        });

        // Cancelled: the handler is told, and the task stays cancelled.
        const second = await rpc("tools/call", { name: "slow", arguments: {} });
        const secondId = second.result?.taskId ?? "";
        expect((await rpc("tasks/cancel", { taskId: secondId })).error).toBeUndefined();
        await Bun.sleep(800);
        expect((await rpc("tasks/get", { taskId: secondId })).result?.status).toBe("cancelled");
        expect(aborted).toContain("Cancelled by the client");
        expect(events).toEqual([
            "created",
            "polled",
            "finished",
            "polled",
            "created",
            "cancelled",
            "finished",
            "polled",
        ]);
    } finally {
        await tasksServer.stop(true);
    }
}, 30_000);

test("tasks outlive a restart: run again with their saved state, or failed when they cannot be", async () => {
    // Two servers on one database, as two processes: the first is left hanging mid-task
    // (a process gone), the second takes its tasks over.
    let release: () => void = () => {};
    const hanging = new Promise<void>((resolve) => (release = resolve));
    function taskServer(runner: string) {
        const { query } = createProcedures<McpCall>();
        const mcp = createMcpServer({
            name: "tasks",
            version: "1",
            procedures: {
                job: query({
                    input: z.object({ label: z.string() }),
                    handler: async (call, input) => {
                        if (call.state === null) {
                            await call.saveState({ step: "rendering", label: input.label });
                            await hanging;
                            return "the first run finished";
                        }
                        const state = call.state as { step: string; label: string };
                        return `${state.label}: resumed at ${state.step}`;
                    },
                    tool: { description: "A job that saves its step, then resumes from it.", task: true },
                }),
                once: query({
                    handler: async () => {
                        await hanging;
                        return "ran once";
                    },
                    tool: { description: "A job that must not run twice.", task: { resume: false } },
                }),
            },
            authenticate: async (request) => ({ session: request.headers.get("x-user") ?? "nobody" }),
            context: (_session, _request, call) => call,
            // Ann's access lasts; Gus's ended while the server was down.
            tasks: { db: database.db, owner: (s) => s, restore: async (o) => (o === "ann" ? o : null), runner },
        });
        return { mcp, server: Bun.serve({ port: 0, routes: mcp.routes }) };
    }
    const first = taskServer("first");
    const second = taskServer("second");
    try {
        const start = (tool: string, args: Record<string, unknown>, user: string) =>
            taskRpc(first.server.url, "tools/call", { name: tool, arguments: args }, user, true);
        const job = (await start("job", { label: "Portrait" }, "ann")).result?.taskId ?? "";
        const once = (await start("once", {}, "ann")).result?.taskId ?? "";
        const orphan = (await start("job", { label: "Map" }, "gus")).result?.taskId ?? "";
        // Until the first run saved its state.
        const saved = async () => {
            const [row] = await database.db<{ n: number }[]>`
                select count(*)::int as n from mcp_tasks where id in (${job}, ${orphan}) and state is not null`;
            return row?.n ?? 0;
        };
        for (let wait = 0; wait < 50 && (await saved()) < 2; wait++) await Bun.sleep(20);
        expect(await saved()).toBe(2);

        // The "restart": the second process takes over what the first left working.
        expect(await second.mcp.resumeTasks()).toBe(3);
        expect(await second.mcp.resumeTasks()).toBe(0);
        const get = (taskId: string, user: string) =>
            taskRpc(second.server.url, "tasks/get", { taskId }, user, true).then((answer) => answer.result);
        for (let wait = 0; wait < 50 && (await get(job, "ann"))?.status === "working"; wait++) await Bun.sleep(20);
        expect(await get(job, "ann")).toMatchObject({
            status: "completed",
            result: { content: [{ type: "text", text: "Portrait: resumed at rendering" }] },
        });
        expect(await get(once, "ann")).toMatchObject({
            status: "failed",
            statusMessage: "The server restarted, and this tool cannot run twice",
        });
        expect(await get(orphan, "gus")).toMatchObject({
            status: "failed",
            statusMessage: "The server restarted, and the access it ran with has ended",
        });

        // The first process's late finish changes nothing: the task ended already.
        release();
        await Bun.sleep(100);
        expect((await get(job, "ann"))?.result).toEqual({
            content: [{ type: "text", text: "Portrait: resumed at rendering" }],
        });
    } finally {
        release();
        await first.server.stop(true);
        await second.server.stop(true);
    }
}, 30_000);

test("restoreSession gives a grant's caller back by its id while the grant lasts, never a browser session", async () => {
    const oauth = createOAuthServer({ db: database.db });
    const user = await signUp(server.url);
    await grantAccessToken(database.db, await userId(user), url("/mcp").href);
    const [grant] = await database.db<{ id: string }[]>`
        select id from sessions where user_id = ${await userId(user)} and kind = 'oauth'`;
    const [browser] = await database.db<{ id: string }[]>`
        select id from sessions where user_id = ${await userId(user)} and kind = 'browser'`;
    expect((await oauth.restoreSession(grant?.id ?? ""))?.user.username).toBe(user.username);
    expect(await oauth.restoreSession(browser?.id ?? "")).toBeNull();
    await database.db`delete from sessions where id = ${grant?.id ?? ""}`;
    expect(await oauth.restoreSession(grant?.id ?? "")).toBeNull();
});

test("a wrong setup fails at startup: tools sharing a name, an input that is not an object", () => {
    const { query } = createProcedures<unknown>();
    const authenticate = async () => ({ session: null });
    const tree = (procedures: Parameters<typeof createMcpServer>[0]["procedures"]) => () =>
        createMcpServer({ name: "t", version: "1", procedures, authenticate, context: () => null });

    const twice = {
        a: { list: query({ handler: () => 1, tool: { description: "A" } }) },
        b: { list: query({ handler: () => 2, tool: { description: "B" } }) },
    };
    expect(tree(twice)).toThrow('a.list and b.list are both the tool "list"');
    expect(
        tree({ one: query({ input: z.string(), handler: (_ctx, input) => input, tool: { description: "S" } }) }),
    ).toThrow("is not an object");
    expect(tree({ bad: query({ handler: () => 1, tool: { name: "has space", description: "X" } }) })).toThrow(
        "not a valid tool name",
    );
    const both = query({
        handler: () => "x",
        tool: { description: "B", text: (out) => out, content: (out) => [{ type: "text", text: out }] },
    });
    expect(tree({ both })).toThrow("both tool.text and tool.content");
});

test("tool.content answers with its blocks, images included", async () => {
    const { query } = createProcedures<null>();
    // A 1x1 PNG.
    const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const mcp = createMcpServer({
        name: "content",
        version: "1",
        procedures: {
            picture: query({
                handler: () => ({ caption: "A pixel", png: pixel }),
                tool: {
                    description: "A picture and its caption.",
                    content: (out) => [
                        { type: "text", text: out.caption },
                        { type: "image", data: out.png, mimeType: "image/png" },
                    ],
                },
            }),
        },
        authenticate: async () => ({ session: null }),
        context: () => null,
    });
    const contentServer = Bun.serve({ port: 0, routes: mcp.routes });
    try {
        const client = new Client({ name: "c", version: "1" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
        clients.push(client);
        await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", contentServer.url)));
        const answer = await client.callTool({ name: "picture", arguments: {} });
        expect(answer.content).toEqual([
            { type: "text", text: "A pixel" },
            { type: "image", data: pixel, mimeType: "image/png" },
        ]);
    } finally {
        await contentServer.stop(true);
    }
});
