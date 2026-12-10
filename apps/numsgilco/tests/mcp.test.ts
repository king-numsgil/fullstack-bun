// The filesystem tools over MCP, through the official SDK client: what a model is told, and
// the tools working as the token's user. What each tool does is fs.test.ts's (over HTTP).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createTestDatabase, grantAccessToken, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let reader: TestUser;
let outsider: TestUser;
const clients: Client[] = [];

const url = (path: string) => new URL(path, server.url);

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    [owner, reader, outsider] = await Promise.all([signUp(server.url), signUp(server.url), signUp(server.url)]);
    const created = await call(server.url, owner, "spaces.create", { name: "Aldor" });
    const { id: spaceId } = (await created.json()) as { id: string };
    await call(server.url, owner, "spaces.members.add", { spaceId, username: reader.username, role: "reader" });
});

afterAll(async () => {
    for (const client of clients) {
        await client.close();
    }
    await server.stop(true);
    await database.drop();
});

/** An MCP client signed in as `user`, speaking protocol 2026-07-28 as Claude does. */
async function clientAs(user: TestUser): Promise<Client> {
    const [row] = await database.db<{ id: number }[]>`select id from users where username = ${user.username}`;
    const token = await grantAccessToken(database.db, row?.id ?? 0, url("/mcp").href);
    const client = new Client(
        { name: "test-client", version: "1.0.0" },
        { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    clients.push(client);
    await client.connect(
        new StreamableHTTPClientTransport(url("/mcp"), {
            requestInit: { headers: { Authorization: `Bearer ${token}` } },
        }),
    );
    return client;
}

async function callTool(client: Client, name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { text: string }[];
    return { text: content.map((part) => part.text).join(""), isError: result.isError === true };
}

test("the model is told how notes are files, and gets the fifteen tools, described", async () => {
    const client = await clientAs(owner);
    expect(client.getInstructions()).toContain('"/<space>/<parents...>/<title>.md"');

    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    expect([...byName.keys()].sort()).toEqual([
        "delete_file",
        "directory_tree",
        "edit_file",
        "generate",
        "get_job",
        "get_render",
        "list_directory",
        "list_renders",
        "move_file",
        "query_notes",
        "read_file",
        "read_multiple_files",
        "render_note",
        "search_files",
        "write_file",
    ]);
    for (const tool of tools) {
        expect(tool.description?.length ?? 0).toBeGreaterThan(40);
        // Every input field is described for the model.
        for (const property of Object.values(tool.inputSchema.properties ?? {})) {
            expect((property as { description?: string }).description).toBeTruthy();
        }
    }
    const hints = (name: string) => byName.get(name)?.annotations;
    for (const name of [
        "list_directory",
        "directory_tree",
        "read_file",
        "read_multiple_files",
        "search_files",
        "render_note",
        "query_notes",
        "get_job",
        "get_render",
        "list_renders",
    ]) {
        expect(hints(name)?.readOnlyHint).toBe(true);
    }
    expect(hints("write_file")).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints("edit_file")).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints("delete_file")).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints("move_file")).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(hints("generate")).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: true });
    // edit_file's dryRun has a default: the model may leave it out.
    expect(byName.get("edit_file")?.inputSchema.required).toEqual(["path", "edits"]);
});

test("the tools act as the token's user: the owner writes, a reader reads, an outsider sees nothing", async () => {
    const asOwner = await clientAs(owner);
    const asReader = await clientAs(reader);
    const asOutsider = await clientAs(outsider);

    const written = await callTool(asOwner, "write_file", {
        path: "/Aldor/Harbor.md",
        content: "---\nvisibility: members\n---\nShips come in.",
    });
    expect(written).toMatchObject({ isError: false });
    expect(written.text).toContain("Created /Aldor/Harbor.md");
    const edited = await callTool(asOwner, "edit_file", {
        path: "/Aldor/Harbor.md",
        edits: [{ oldText: "come in", newText: "come and go" }],
    });
    expect(edited.text).toContain("+Ships come and go.");

    expect(await callTool(asReader, "read_file", { path: "/Aldor/Harbor.md" })).toEqual({
        text: "---\nvisibility: members\n---\nShips come and go.",
        isError: false,
    });
    const refused = await callTool(asReader, "write_file", { path: "/Aldor/Harbor.md", content: "Mine now." });
    expect(refused.isError).toBe(true);

    const hidden = await callTool(asOutsider, "read_file", { path: "/Aldor/Harbor.md" });
    expect(hidden.isError).toBe(true);
    expect(hidden.text).toStartWith('No space "Aldor"');

    // Invalid input reaches the model as a readable error.
    const invalid = await callTool(asOwner, "read_file", { path: "/Aldor/Harbor.md", head: -1 });
    expect(invalid.isError).toBe(true);
    expect(invalid.text).toContain("- head: ");
});

test("the query tools: a query run in a space, and a note shown with its results", async () => {
    const client = await clientAs(owner);
    await callTool(client, "write_file", {
        path: "/Aldor/Docks.md",
        content: "---\nvisibility: members\nBerths: 12\n---\nBusy.",
    });
    await callTool(client, "write_file", {
        path: "/Aldor/Port.md",
        content: "```query\nlist Berths where Berths\n```",
    });

    expect(
        await callTool(client, "query_notes", { path: "/Aldor", query: "table Berths * 2 as Both where Berths" }),
    ).toEqual({
        text: "1 note:\n\n| Note | Both |\n| --- | --- |\n| /Aldor/Docks.md | 24 |",
        isError: false,
    });
    expect((await callTool(client, "render_note", { path: "/Aldor/Port.md" })).text).toBe(
        "1 note:\n\n| Note | Berths |\n| --- | --- |\n| /Aldor/Docks.md | 12 |",
    );
    // A mistake reaches the model as an error it can read.
    const mistake = await callTool(client, "query_notes", { path: "/Aldor", query: "list sort" });
    expect(mistake.isError).toBe(true);
    expect(mistake.text).toContain("This query has a mistake: Line 1, column 10");
});
