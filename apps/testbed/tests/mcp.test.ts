// The MCP server (createMcpServer), through the official SDK client: the procedures marked
// `tool`, called as the user a token was granted to, with their middleware, validation and
// invalidations. Tokens come from grantAccessToken; the sign-in itself is oauth.test.ts's.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { setRole } from "@numsgil/framework/db";
import { createAttemptLimiter, createMcpServer, createProcedures, type McpCall } from "@numsgil/framework/server";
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
});
