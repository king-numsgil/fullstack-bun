// The query tools (server/fs/queries.ts), over HTTP: render_note shows a note's queries
// with their results, query_notes runs one in a space or a note; both as the caller sees it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { parseQuery } from "../app/markdown/query.ts";
import { startServer } from "../server.ts";
import { MAX_ROWS, resultTable } from "../server/fs/queries.ts";
import { SpaceTree } from "../server/fs/paths.ts";
import type { QueryNote } from "../server/query/fields.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;
let reader: TestUser;
let outsider: TestUser;

async function tool(user: TestUser, name: string, input: unknown): Promise<string> {
    const response = await call(server.url, user, `fs.${name}`, input);
    if (!response.ok) {
        throw new Error(`fs.${name}: ${response.status} ${await response.text()}`);
    }
    return ((await response.json()) as { text: string }).text;
}

async function failure(user: TestUser, name: string, input: unknown): Promise<{ code: string; message: string }> {
    const response = await call(server.url, user, `fs.${name}`, input);
    expect(response.ok).toBe(false);
    return ((await response.json()) as { error: { code: string; message: string } }).error;
}

const INDEX = [
    "---",
    "visibility: members",
    "MinLevel: 2",
    "---",
    "Monsters worth the trip:",
    "",
    "```query",
    'table Level, Gold / Weight as "Gold/kg", Lair.Danger',
    "from #monster",
    "where Level >= this.MinLevel",
    "sort Level",
    "```",
    "",
    "> [!note] The weak",
    "> ```query",
    "> list where Level < 3",
    "> ```",
    "",
    ":::aside Heavy",
    "```query",
    "list where Weight > 3",
    "```",
    ":::",
    "",
    "```query",
    "list from nowhere",
    "```",
].join("\n");

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    [owner, reader, outsider] = await Promise.all([signUp(server.url), signUp(server.url), signUp(server.url)]);
    const space = (await (await call(server.url, owner, "spaces.create", { name: "Bestiary" })).json()) as {
        id: string;
    };
    await call(server.url, owner, "spaces.members.add", {
        spaceId: space.id,
        username: reader.username,
        role: "reader",
    });
    const files: [string, string][] = [
        [
            "Goblins",
            'visibility: members\ntags: [monster]\nLevel: 1\nGold: 30\nWeight: 3\nLair: "[[Caves]]"\nMotto: "Shiny | mine"',
        ],
        ["Trolls", "visibility: members\ntags: [monster]\nLevel: 5\nGold: 100\nWeight: 4\nLair: Caves"],
        ["Caves", "visibility: members\nDanger: high"],
        ["Secret", "visibility: private\ntags: [monster]\nLevel: 9"],
    ];
    for (const [title, front] of files) {
        await tool(owner, "write_file", { path: `/Bestiary/${title}.md`, content: `---\n${front}\n---\n${title}.` });
    }
    await tool(owner, "write_file", { path: "/Bestiary/Index.md", content: INDEX });
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

test("render_note: the note's Markdown, each query followed by its results, in callouts and containers too", async () => {
    const text = await tool(owner, "render_note", { path: "/Bestiary/Index.md" });
    // No front matter; the query as written, then its table: paths first, `this` read, a link followed.
    expect(text).toStartWith("Monsters worth the trip:\n\n```query\ntable Level,");
    expect(text).toContain(
        [
            "sort Level",
            "```",
            "",
            "2 notes:",
            "",
            "| Note | Level | Gold/kg | Lair.Danger |",
            "| --- | --- | --- | --- |",
            "| /Bestiary/Trolls.md | 5 | 25 | high |",
            "| /Bestiary/Secret.md | 9 |  |  |",
        ].join("\n"),
    );
    // In a callout, quoted like the rest of it.
    expect(text).toContain(
        [
            "> [!note] The weak",
            "> ```query",
            "> list where Level < 3",
            "> ```",
            ">",
            "> 1 note:",
            ">",
            "> | Note |",
            "> | --- |",
            "> | /Bestiary/Goblins.md |",
        ].join("\n"),
    );
    // In a container, inside it.
    expect(text).toMatch(
        /:::aside Heavy\n```query\nlist where Weight > 3\n```\n\n1 note:\n\n\| Note \|\n\| --- \|\n\| \/Bestiary\/Trolls\.md \|\n+:::/,
    );
    // A mistake says so in place.
    expect(text).toContain(
        '```query\nlist from nowhere\n```\n\nThis query has a mistake: Line 1, column 11: Expected a #tag or a [[note]], found "nowhere"',
    );
});

test("render_note as a reader: only what they may read", async () => {
    const text = await tool(reader, "render_note", { path: "/Bestiary/Index.md" });
    expect(text).toContain(
        "1 note:\n\n| Note | Level | Gold/kg | Lair.Danger |\n| --- | --- | --- | --- |\n| /Bestiary/Trolls.md | 5 | 25 | high |",
    );
    expect(text).not.toContain("Secret");
    // A note without queries is its Markdown; a space is not a note; an outsider sees nothing.
    expect(await tool(reader, "render_note", { path: "/Bestiary/Caves.md" })).toBe("Caves.");
    expect((await failure(reader, "render_note", { path: "/Bestiary" })).code).toBe("INVALID_INPUT");
    expect((await failure(outsider, "render_note", { path: "/Bestiary/Index.md" })).code).toBe("NOT_FOUND");
});

test("query_notes: in a space, or in a note read as `this`; cells escaped for the table", async () => {
    expect(
        await tool(owner, "query_notes", { path: "/Bestiary", query: "table Level, Motto from #monster sort Level" }),
    ).toBe(
        [
            "3 notes:",
            "",
            "| Note | Level | Motto |",
            "| --- | --- | --- |",
            "| /Bestiary/Goblins.md | 1 | Shiny \\| mine |",
            "| /Bestiary/Trolls.md | 5 |  |",
            "| /Bestiary/Secret.md | 9 |  |",
        ].join("\n"),
    );
    // In the index, `this.MinLevel` is 2; in the space alone, there is no `this`.
    const inNote = await tool(reader, "query_notes", {
        path: "/Bestiary/Index.md",
        query: "list where Level >= this.MinLevel",
    });
    expect(inNote).toBe("1 note:\n\n| Note |\n| --- |\n| /Bestiary/Trolls.md |");
    expect(await tool(reader, "query_notes", { path: "/Bestiary", query: "list where Level >= this.MinLevel" })).toBe(
        "No notes match this query.",
    );
    // A note never lists itself.
    expect(await tool(owner, "query_notes", { path: "/Bestiary/Caves.md", query: "list where Danger" })).toBe(
        "No notes match this query.",
    );
});

test("query_notes: a mistake, the root, an outsider", async () => {
    expect(await failure(owner, "query_notes", { path: "/Bestiary", query: "list where Level >" })).toEqual({
        code: "INVALID_INPUT",
        message: "This query has a mistake: Line 1, column 19: Expected a field or a value, found the end",
    });
    expect((await failure(owner, "query_notes", { path: "/", query: "list" })).code).toBe("INVALID_INPUT");
    expect((await failure(outsider, "query_notes", { path: "/Bestiary", query: "list" })).code).toBe("NOT_FOUND");
});

test("a result past the cap says how many it left out", () => {
    const note = (i: number): QueryNote => ({
        id: `N${i}`,
        title: `Note ${i}`,
        tags: [],
        properties: [],
        parentId: null,
        created: "2026-12-08T00:00:00.000Z",
        updated: "2026-12-08T00:00:00.000Z",
        portraitUrl: null,
        href: "",
        owner: null,
    });
    const rows = Array.from({ length: MAX_ROWS + 5 }, (_, i) => ({ note: note(i), cells: [] }));
    const tree = new SpaceTree({ space: { id: "S", name: "Big", role: "owner" }, name: "Big" }, []);
    const text = resultTable({ query: parseQuery("list"), rows }, tree);
    expect(text).toStartWith(`${MAX_ROWS + 5} notes:`);
    // The header, its rule, and MAX_ROWS rows.
    expect(text.split("\n").filter((line) => line.startsWith("| "))).toHaveLength(MAX_ROWS + 2);
    expect(text).toEndWith("And 5 more: add a limit, or narrow the query.");
});
