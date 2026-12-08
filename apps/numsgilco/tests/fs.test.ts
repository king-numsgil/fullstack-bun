// The filesystem tools (server/fs/, app/routes/api/(authed)/fs/), over HTTP: notes as files,
// front matter, edits, moves, the trash, and who sees and changes what through them. The MCP
// endpoint will serve these same procedures.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { startServer } from "../server.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let editor: TestUser;
let reader: TestUser;
let outsider: TestUser;
let spaceId: string;

async function tool(user: TestUser | null, name: string, input: unknown): Promise<string> {
    const response = await call(server.url, user, `fs.${name}`, input);
    if (!response.ok) {
        throw new Error(`fs.${name}: ${response.status} ${await response.text()}`);
    }
    return ((await response.json()) as { text: string }).text;
}

/** The error a tool call fails with: its code and message. */
async function failure(
    user: TestUser | null,
    name: string,
    input: unknown,
): Promise<{ code: string; message: string }> {
    const response = await call(server.url, user, `fs.${name}`, input);
    expect(response.ok).toBe(false);
    return ((await response.json()) as { error: { code: string; message: string } }).error;
}

async function as<T>(user: TestUser, key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, user, key, input);
    if (!response.ok) {
        throw new Error(`${key}: ${response.status} ${await response.text()}`);
    }
    return response.json() as Promise<T>;
}

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    [owner, editor, reader, outsider] = await Promise.all([
        signUp(server.url),
        signUp(server.url),
        signUp(server.url),
        signUp(server.url),
    ]);
    spaceId = (await as<{ id: string }>(owner, "spaces.create", { name: "Aldor" })).id;
    for (const [user, role] of [
        [editor, "editor"],
        [reader, "reader"],
    ] as const) {
        await as(owner, "spaces.members.add", { spaceId, username: user.username, role });
    }
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

test("writing under folders that are not notes yet creates them, empty", async () => {
    const text = await tool(editor, "write_file", { path: "/Aldor/Places/Harbor.md", content: "The harbor." });
    expect(text).toContain("Created /Aldor/Places/Harbor.md");
    expect(text).toContain("Places");

    expect(await tool(editor, "list_directory", { path: "/" })).toBe("[DIR] Aldor");
    expect(await tool(editor, "list_directory", { path: "/Aldor" })).toBe("[FILE] Places.md\n[DIR] Places");
    expect(await tool(editor, "list_directory", { path: "/Aldor/Places/" })).toBe("[FILE] Harbor.md");
    expect(JSON.parse(await tool(editor, "directory_tree", { path: "/Aldor" }))).toEqual([
        { name: "Places.md", type: "file" },
        { name: "Places", type: "directory", children: [{ name: "Harbor.md", type: "file" }] },
    ]);
    expect(await tool(editor, "read_file", { path: "/Aldor/Places.md" })).toBe("---\nvisibility: private\n---\n");
});

test("a note reads as front matter and text, and writes back the same", async () => {
    const content = [
        "---",
        "visibility: members",
        "tags:",
        "  - city",
        "  - coast",
        "Status: draft",
        "Ruler:",
        "  - The council",
        "  - The guild",
        "---",
        "# Port Vell",
        "",
        "See [[Harbor]].",
    ].join("\n");
    await tool(editor, "write_file", { path: "/Aldor/Places/Port Vell.md", content });
    expect(await tool(editor, "read_file", { path: "/Aldor/Places/Port Vell.md" })).toBe(content);

    // The app sees the same fields.
    const tree = await as<{ id: string; title: string; tags: string[]; visibility: string }[]>(owner, "notes.tree", {
        spaceId,
    });
    expect(tree.find((note) => note.title === "Port Vell")).toMatchObject({
        tags: ["city", "coast"],
        visibility: "members",
    });

    // Without front matter, the text changes and the rest stays.
    await tool(editor, "write_file", { path: "/Aldor/Places/Port Vell.md", content: "Shorter." });
    expect(await tool(editor, "read_file", { path: "/Aldor/Places/Port Vell.md" })).toBe(
        content.slice(0, content.indexOf("# Port Vell")) + "Shorter.",
    );
    expect(await tool(editor, "read_file", { path: "/Aldor/Places/Port Vell.md", head: 2 })).toBe(
        "---\nvisibility: members",
    );
    expect(await tool(editor, "read_file", { path: "/Aldor/Places/Port Vell.md", tail: 1 })).toBe("Shorter.");
});

test("a note is found by its name, whatever folders the path says, and in any case", async () => {
    for (const path of [
        "/Aldor/Wrong/Harbor.md",
        "/aldor/harbor",
        "Aldor\\Places\\HARBOR.md",
        "/Aldor/./x/../Harbor.md",
    ]) {
        expect(await tool(owner, "read_file", { path })).toBe("---\nvisibility: private\n---\nThe harbor.");
    }
    expect(await failure(owner, "read_file", { path: "/Aldor/Nowhere.md" })).toMatchObject({ code: "NOT_FOUND" });
    expect((await failure(owner, "read_file", { path: "/Nope/Harbor.md" })).message).toContain("/Aldor");
});

test("search_files: text in names, or a glob", async () => {
    expect(await tool(owner, "search_files", { path: "/", pattern: "harb" })).toBe("/Aldor/Places/Harbor.md");
    expect(await tool(owner, "search_files", { path: "/Aldor", pattern: "*.md" })).toBe(
        ["/Aldor/Places.md", "/Aldor/Places/Harbor.md", "/Aldor/Places/Port Vell.md"].join("\n"),
    );
    expect(await tool(owner, "search_files", { path: "/Aldor", pattern: "*.md", excludePatterns: ["Places/**"] })).toBe(
        "/Aldor/Places.md",
    );
    expect(await tool(owner, "search_files", { path: "/", pattern: "zzz" })).toBe("No matches found.");
});

test("edit_file: exact replacements, a diff back, clear refusals", async () => {
    await tool(editor, "write_file", { path: "/Aldor/Lore.md", content: "One.\nTwo.\nTwo.\nThree." });
    const diff = await tool(editor, "edit_file", {
        path: "/Aldor/Lore.md",
        edits: [{ oldText: "One.", newText: "First." }],
    });
    expect(diff).toContain("--- /Aldor/Lore.md");
    expect(diff).toContain("-One.\n+First.");
    expect(await tool(editor, "read_file", { path: "/Aldor/Lore.md", tail: 4 })).toBe("First.\nTwo.\nTwo.\nThree.");

    const twice = await failure(editor, "edit_file", {
        path: "/Aldor/Lore.md",
        edits: [{ oldText: "Two.", newText: "2" }],
    });
    expect(twice).toMatchObject({ code: "INVALID_INPUT" });
    expect(twice.message).toContain("2 times");
    const missing = await failure(editor, "edit_file", {
        path: "/Aldor/Lore.md",
        edits: [{ oldText: "Four.", newText: "4" }],
    });
    expect(missing.message).toContain("not found");

    const dry = await tool(editor, "edit_file", {
        path: "/Aldor/Lore.md",
        edits: [{ oldText: "Three.", newText: "Last." }],
        dryRun: true,
    });
    expect(dry).toContain("+Last.");
    expect(await tool(editor, "read_file", { path: "/Aldor/Lore.md", tail: 1 })).toBe("Three.");

    // The front matter is part of the file: editing it changes the note's fields.
    await tool(editor, "edit_file", {
        path: "/Aldor/Lore.md",
        edits: [{ oldText: "visibility: private", newText: "visibility: members\ntags:\n  - lore" }],
    });
    const tree = await as<{ title: string; tags: string[]; visibility: string }[]>(owner, "notes.tree", { spaceId });
    expect(tree.find((note) => note.title === "Lore")).toMatchObject({ tags: ["lore"], visibility: "members" });
});

test("move_file renames and moves; links follow; it never overwrites", async () => {
    await tool(editor, "write_file", { path: "/Aldor/Index.md", content: "Go to [[Harbor]]." });
    const text = await tool(editor, "move_file", {
        source: "/Aldor/Places/Harbor.md",
        destination: "/Aldor/Docks/Old Port.md",
    });
    expect(text).toContain("Moved /Aldor/Places/Harbor.md to /Aldor/Docks/Old Port.md");
    expect(await tool(editor, "read_file", { path: "/Aldor/Index.md", tail: 1 })).toBe("Go to [[Old Port]].");
    expect(await tool(editor, "list_directory", { path: "/Aldor/Docks" })).toBe("[FILE] Old Port.md");

    expect(
        await failure(editor, "move_file", { source: "/Aldor/Index.md", destination: "/Aldor/Lore.md" }),
    ).toMatchObject({ code: "CONFLICT" });
    await as(owner, "spaces.create", { name: "Elsewhere" });
    expect(
        await failure(editor, "move_file", { source: "/Aldor/Index.md", destination: "/Elsewhere/Index.md" }),
    ).toMatchObject({ code: "NOT_FOUND" });
    expect(
        await failure(owner, "move_file", { source: "/Aldor/Index.md", destination: "/Elsewhere/Index.md" }),
    ).toMatchObject({ code: "INVALID_INPUT" });
});

test("delete_file moves a note to the trash", async () => {
    await tool(editor, "write_file", { path: "/Aldor/Scrap.md", content: "Gone soon." });
    expect(await tool(editor, "delete_file", { path: "/Aldor/Scrap.md" })).toContain("trash");
    expect(await failure(editor, "read_file", { path: "/Aldor/Scrap.md" })).toMatchObject({ code: "NOT_FOUND" });
    const trash = await as<{ title: string }[]>(owner, "trash.list", { spaceId });
    expect(trash.map((note) => note.title)).toContain("Scrap");
});

test("titles and space names cannot hold a slash", async () => {
    const fields = { body: "", parentId: null, tags: [], properties: [], visibility: "private", sharedWith: [] };
    for (const title of ["A/B", "A\\B"]) {
        const response = await call(server.url, owner, "notes.create", { spaceId, fields: { ...fields, title } });
        expect(response.status).toBe(400);
    }
    expect((await call(server.url, owner, "spaces.create", { name: "Up/Down" })).status).toBe(400);
});

test("property names are letters and digits, through the tools and the app alike", async () => {
    const refused = await failure(editor, "write_file", {
        path: "/Aldor/Stats.md",
        content: "---\nHit points: 84\n---\nTough.",
    });
    expect(refused.code).toBe("INVALID_INPUT");
    expect(refused.message).toContain(
        `"Hit points" cannot be a property's name: use letters and digits, starting with a letter (like hitPoints)`,
    );
    expect(await failure(editor, "read_file", { path: "/Aldor/Stats.md" })).toMatchObject({ code: "NOT_FOUND" });
    await tool(editor, "write_file", { path: "/Aldor/Stats.md", content: "---\nhitPoints: 84\n---\nTough." });

    const fields = { title: "Stats 2", body: "", parentId: null, tags: [], visibility: "private", sharedWith: [] };
    const bad = { ...fields, properties: [{ key: "hit-points", value: "84" }] };
    expect((await call(server.url, owner, "notes.create", { spaceId, fields: bad })).status).toBe(400);
});

test("two spaces with one name get their id in their folder's name", async () => {
    const first = await as<{ id: string }>(outsider, "spaces.create", { name: "Twin" });
    const second = await as<{ id: string }>(outsider, "spaces.create", { name: "Twin" });
    expect((await tool(outsider, "list_directory", { path: "/" })).split("\n").sort()).toEqual(
        [`[DIR] Twin (${first.id})`, `[DIR] Twin (${second.id})`].sort(),
    );
    await tool(outsider, "write_file", { path: `/Twin (${second.id})/Note.md`, content: "In the second." });
    expect(await tool(outsider, "list_directory", { path: `/${second.id}` })).toBe("[FILE] Note.md");
});

test("a reader sees only what the app shows them, as text, and changes nothing", async () => {
    await tool(owner, "write_file", { path: "/Aldor/Secret.md", content: "Private." });
    await tool(owner, "write_file", {
        path: "/Aldor/Public.md",
        content: "---\nvisibility: members\n---\nSee [[Secret|the plan]] and [[Secret]], and [[Lore]].",
    });

    const listing = await tool(reader, "list_directory", { path: "/Aldor" });
    expect(listing).toContain("[FILE] Public.md");
    expect(listing).not.toContain("Secret");
    expect(await tool(reader, "search_files", { path: "/", pattern: "secret" })).toBe("No matches found.");
    expect(await failure(reader, "read_file", { path: "/Aldor/Secret.md" })).toMatchObject({ code: "NOT_FOUND" });

    // Links to notes the reader cannot see are plain text; the others stay links.
    expect(await tool(reader, "read_file", { path: "/Aldor/Public.md", tail: 1 })).toBe(
        "See the plan and Secret, and [[Lore]].",
    );

    for (const [name, input] of [
        ["write_file", { path: "/Aldor/Public.md", content: "Mine now." }],
        ["write_file", { path: "/Aldor/New.md", content: "Hello." }],
        ["edit_file", { path: "/Aldor/Public.md", edits: [{ oldText: "See", newText: "Saw" }] }],
        ["move_file", { source: "/Aldor/Public.md", destination: "/Aldor/Moved.md" }],
        ["delete_file", { path: "/Aldor/Public.md" }],
    ] as const) {
        expect((await failure(reader, name, input)).code).toBe("FORBIDDEN");
    }
    // A note the reader cannot see is NOT_FOUND to change, as to read.
    expect((await failure(reader, "delete_file", { path: "/Aldor/Secret.md" })).code).toBe("NOT_FOUND");
});

test("someone outside the space, or logged out, gets nothing", async () => {
    expect(await tool(outsider, "list_directory", { path: "/" })).not.toContain("Aldor");
    expect((await failure(outsider, "read_file", { path: "/Aldor/Public.md" })).code).toBe("NOT_FOUND");
    expect((await failure(outsider, "write_file", { path: "/Aldor/Mine.md", content: "x" })).code).toBe("NOT_FOUND");
    expect((await failure(null, "list_directory", { path: "/" })).code).toBe("UNAUTHORIZED");
});
