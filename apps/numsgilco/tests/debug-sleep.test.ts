// debug_sleep (server/debug-sleep.ts), the temporary tool for measuring long calls: it waits,
// sends progress the client receives, refuses non-admins, and is not cut by our own server.
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createTestDatabase, grantAccessToken, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let admin: TestUser;
let member: TestUser;
const clients: Client[] = [];

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, storage: null, discord: fakeDiscord.login });
    [admin, member] = await Promise.all([signUp(server.url), signUp(server.url)]);
    await database.db`update users set role = 'admin' where username = ${admin.username}`;
});

afterAll(async () => {
    for (const client of clients) {
        await client.close();
    }
    await server.stop(true);
    await database.drop();
});

async function clientAs(user: TestUser): Promise<Client> {
    const mcp = new URL("/mcp", server.url);
    const [row] = await database.db<{ id: number }[]>`select id from users where username = ${user.username}`;
    const token = await grantAccessToken(database.db, row?.id ?? 0, mcp.href);
    const client = new Client(
        { name: "test-client", version: "1.0.0" },
        { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    clients.push(client);
    await client.connect(
        new StreamableHTTPClientTransport(mcp, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
    );
    return client;
}

const textOf = (result: { content: unknown }) => (result.content as { text: string }[]).map((p) => p.text).join("");

test("it waits, and the client receives its progress", async () => {
    const client = await clientAs(admin);
    const seen: number[] = [];
    const result = await client.callTool(
        { name: "debug_sleep", arguments: { seconds: 4, every: 1 } },
        { onprogress: (progress) => seen.push(progress.progress) },
    );
    expect(textOf(result)).toBe("Slept 4 s, with 3 progress notification(s).");
    expect(seen).toEqual([1, 2, 3]);
}, 15_000);

test("a call silent for longer than Bun's idle timeout still gets its answer", async () => {
    const client = await clientAs(admin);
    const result = await client.callTool(
        { name: "debug_sleep", arguments: { seconds: 15, progress: false } },
        { timeout: 30_000 },
    );
    expect(textOf(result)).toBe("Slept 15 s, with 0 progress notification(s).");
}, 30_000);

test("a client giving up is logged as a cancel, when it happened", async () => {
    const client = await clientAs(admin);
    const lines: string[] = [];
    const spy = spyOn(console, "log").mockImplementation((line: unknown) => {
        lines.push(String(line));
    });
    try {
        const abort = new AbortController();
        setTimeout(() => abort.abort(), 1500);
        await client
            .callTool({ name: "debug_sleep", arguments: { seconds: 10 } }, { signal: abort.signal })
            .catch(() => null);
        const cancelled = async () => lines.find((line) => line.includes(`"event":"cancelled"`));
        for (let wait = 0; wait < 40 && !(await cancelled()); wait++) await Bun.sleep(100);
        const line = await cancelled();
        expect(line).toBeDefined();
        const elapsed = (JSON.parse(line?.slice(line.indexOf("{")) ?? "{}") as { elapsed: number }).elapsed;
        expect(elapsed).toBeGreaterThanOrEqual(1);
        expect(elapsed).toBeLessThan(4);
    } finally {
        spy.mockRestore();
    }
}, 15_000);

test("only an admin may run it", async () => {
    const client = await clientAs(member);
    const result = await client.callTool({ name: "debug_sleep", arguments: { seconds: 1 } });
    expect([result.isError, textOf(result)]).toEqual([true, "Only an admin may run debug_sleep"]);
});
