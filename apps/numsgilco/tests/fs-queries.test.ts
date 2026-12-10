// The query tools (server/fs/queries.ts), over HTTP: render_note shows a note's queries
// with their results, query_notes runs one in a space or a note; both as the caller sees it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { parseQuery } from "../app/markdown/query.ts";
import { startServer } from "../server.ts";
import { MAX_ROWS, resultTable } from "../server/fs/queries.ts";
import { SpaceTree } from "../server/fs/paths.ts";
import type { QueryNote } from "../app/markdown/compute/note.ts";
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
    for (const [title, visibility, body] of [
        ["Physics", "members", ["```vars", "Rho = 1.225", "drag(v, cd) = 0.5 * Rho * pow(v, 2) * cd", "```"]],
        ["Vault", "private", ["```vars", "Hoard = 1000", "```"]],
        ["Ledger", "members", LEDGER],
    ] as const) {
        const content = [`---\nvisibility: ${visibility}\n---`, ...body].join("\n");
        await tool(owner, "write_file", { path: `/Bestiary/${title}.md`, content });
    }
});

const LEDGER = [
    "Trolls carry `= [[Trolls]].Gold` gold; drag at 10 m/s is `= [[Physics]].drag(10, 1)`. Hoard: `= [[Vault]].Hoard`.",
    "Total `= Total`, a share `= Share`, among five `= perHead(5)`.",
    "",
    "```vars",
    "Total = [[Trolls]].Gold + [[Goblins]].Gold",
    "perHead(n) = Total / n",
    "Share = perHead(2)",
    "```",
];

test("render_note: = values show what the note computes, as the caller may see it; vars blocks are left out", async () => {
    expect(await tool(owner, "render_note", { path: "/Bestiary/Ledger.md" })).toBe(
        ["Trolls carry 100 gold; drag at 10 m/s is 61.25. Hoard: 1000.", "Total 130, a share 65, among five 26."].join(
            "\n",
        ),
    );
    // The vault is the owner's alone: a reader gets nothing from it.
    expect(await tool(reader, "render_note", { path: "/Bestiary/Ledger.md" })).toStartWith(
        "Trolls carry 100 gold; drag at 10 m/s is 61.25. Hoard: —.",
    );
});

test("query_notes: values read like properties, and the note's functions run in it", async () => {
    expect(
        await tool(reader, "query_notes", {
            path: "/Bestiary/Ledger.md",
            query: "table perHead(Level), [[Ledger]].Share, [[Vault]].Hoard from #monster sort Level",
        }),
    ).toBe(
        [
            "2 notes:",
            "",
            "| Note | perHead(Level) | [[Ledger]].Share | [[Vault]].Hoard |",
            "| --- | --- | --- | --- |",
            "| /Bestiary/Goblins.md | 130 | 65 |  |",
            "| /Bestiary/Trolls.md | 26 | 65 |  |",
        ].join("\n"),
    );
});

test("write_file saves, then lists what the note computes that went wrong", async () => {
    const content = [
        "Level `= Level >`.",
        "",
        "```query",
        "list from nowhere",
        "```",
        "",
        "```vars",
        "a = b + 1",
        "b = a + 1",
        "Missing = [[Physics]].dargh(1)",
        "Short = [[Physics]].drag(1)",
        "Fine = [[Physics]].drag(2, 1)",
        "```",
    ].join("\n");
    expect(await tool(owner, "write_file", { path: "/Bestiary/Broken.md", content })).toBe(
        [
            "Created /Bestiary/Broken.md",
            "",
            "Saved, but what it computes has problems (render_note shows them in place):",
            "- a: cycle: a → b → a",
            "- b: cycle: a → b → a",
            "- `= Level >`: Line 1, column 8: Expected a field or a value, found the end",
            '- A query: Line 1, column 11: Expected a #tag or a [[note]], found "nowhere"',
            '- Physics has no function "dargh"',
            "- Physics.drag(v, cd) takes 2 arguments, given 1",
        ].join("\n"),
    );
    // Nothing wrong: the answer as before.
    expect(await tool(owner, "write_file", { path: "/Bestiary/Broken.md", content: "```vars\nFine = 1\n```" })).toBe(
        "Wrote /Bestiary/Broken.md",
    );
});

test("edit_file: a dry run says when saving would be refused; the edit itself is refused, saving nothing", async () => {
    const edit = {
        path: "/Bestiary/Ledger.md",
        edits: [{ oldText: "Share = perHead(2)", newText: "Share = perHead(2" }],
    };
    const reason = 'body: In a vars block: Line 7, column 18: Expected ")"';
    expect(await tool(owner, "edit_file", { ...edit, dryRun: true })).toStartWith(
        `Dry run, nothing saved (saving it would be refused: ${reason}):\n`,
    );
    expect(await failure(owner, "edit_file", edit)).toEqual({ code: "INVALID_INPUT", message: reason });
    expect(await tool(owner, "render_note", { path: "/Bestiary/Ledger.md" })).toContain("a share 65");
    // A dry run of an edit that would save says nothing more.
    const fine = {
        path: "/Bestiary/Ledger.md",
        edits: [{ oldText: "perHead(2)", newText: "perHead(5)" }],
        dryRun: true,
    };
    expect(await tool(owner, "edit_file", fine)).toStartWith("Dry run, nothing saved:\n");
    // An edit that saves, and breaks a value: listed after the diff.
    const cycle = {
        path: "/Bestiary/Ledger.md",
        edits: [{ oldText: "Share = perHead(2)", newText: "Share = Share + 1" }],
    };
    expect(await tool(owner, "edit_file", cycle)).toEndWith(
        "\n\nSaved, but what it computes has problems (render_note shows them in place):\n- Share: cycle: Share → Share\n- `= Share`: cycle: Share → Share",
    );
    // In place: the failing block shows what fails, where a working one shows nothing.
    expect(await tool(owner, "render_note", { path: "/Bestiary/Ledger.md" })).toEndWith(
        "a share `= Share` (this value has a mistake: cycle: Share → Share), among five 26.\n\n" +
            "This vars block has problems:\n- Share: cycle: Share → Share",
    );
    await tool(owner, "edit_file", {
        path: "/Bestiary/Ledger.md",
        edits: [{ oldText: "Share = Share + 1", newText: "Share = perHead(2)" }],
    });
});

test("a note's vars blocks are kept in its vars column, through the trash too", async () => {
    const stored = async () =>
        (await database.db<{ id: string; vars: string[] }[]>`select id, vars from notes where title = 'Physics'`)[0]!;
    const physics = await stored();
    expect(physics.vars).toEqual(["Rho = 1.225\ndrag(v, cd) = 0.5 * Rho * pow(v, 2) * cd"]);
    const ledger = () => tool(owner, "render_note", { path: "/Bestiary/Ledger.md" });

    // Deleted, its values are gone; restored from the trash, they are back.
    expect((await call(server.url, owner, "notes.remove", { noteId: physics.id })).ok).toBe(true);
    expect(await ledger()).toContain("drag at 10 m/s is —.");
    expect((await call(server.url, owner, "trash.restore", { noteId: physics.id })).ok).toBe(true);
    expect((await stored()).vars).toEqual(physics.vars);
    expect(await ledger()).toContain("drag at 10 m/s is 61.25.");

    // A save without vars empties it.
    const scratch = async (content: string) => {
        await tool(owner, "write_file", { path: "/Bestiary/Scratch.md", content });
        return (await database.db<{ vars: string[] }[]>`select vars from notes where title = 'Scratch'`)[0]!.vars;
    };
    expect(await scratch("```vars\nA = 1\n```\n> [!note]\n> ```vars\n> B = 2\n> ```")).toEqual(["A = 1", "B = 2"]);
    expect(await scratch("No more vars.")).toEqual([]);
});

test("meters and plots are for people: render_note leaves them out, a save lists what fails in them", async () => {
    const content = [
        "Before.",
        "",
        "```meter",
        "value: [[Trolls]].Level",
        "max: 10",
        "",
        "label: Broken",
        "value: nope(1)",
        "max: 10",
        "```",
        "",
        "```plot",
        "y: x",
        "to: [[Trolls]].Motto",
        "```",
        "",
        "```controls",
        "property: Level",
        "min: 0",
        "max: Nowhere",
        "```",
        "",
        "After.",
    ].join("\n");
    expect(await tool(owner, "write_file", { path: "/Bestiary/Gauges.md", content })).toBe(
        [
            "Created /Bestiary/Gauges.md",
            "",
            "Saved, but what it computes has problems (render_note shows them in place):",
            '- The meter Broken: value: No function "nope"',
            "- A plot: to is not a number",
            "- The control for Level: max is not a number",
        ].join("\n"),
    );
    expect(await tool(owner, "render_note", { path: "/Bestiary/Gauges.md" })).toBe("Before.\n\nAfter.");
    // Alone in a note, or last in it: nothing left behind.
    await tool(owner, "write_file", { path: "/Bestiary/Gauges.md", content: "```plot\ny: x\nto: 1\n```" });
    expect(await tool(owner, "render_note", { path: "/Bestiary/Gauges.md" })).toBe("");
    await tool(owner, "write_file", { path: "/Bestiary/Gauges.md", content: "Text.\n\n```plot\ny: x\nto: 1\n```\n" });
    expect(await tool(owner, "render_note", { path: "/Bestiary/Gauges.md" })).toBe("Text.");
});

test("write_file refuses a vars block that does not read, or that names a property", async () => {
    const refused = (content: string) => failure(owner, "write_file", { path: "/Bestiary/Draft.md", content });
    expect(await refused("---\nGold: 1\n---\n```vars\nGold = 2\n```")).toEqual({
        code: "INVALID_INPUT",
        message: "body: Gold is both a property and a vars name: rename one of them",
    });
    expect(await refused("Text\n```vars\nGold = (2\n```")).toEqual({
        code: "INVALID_INPUT",
        message: 'body: In a vars block: Line 3, column 10: Expected ")"',
    });
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

test("render_note: the note's Markdown, each query replaced by its results, in callouts and containers too", async () => {
    // No front matter, no query as written: as on the note's page. Paths first, `this` read, a link followed;
    // in a callout, quoted like the rest of it; in a container, inside it; a mistake says so in place.
    expect(await tool(owner, "render_note", { path: "/Bestiary/Index.md" })).toBe(
        [
            "Monsters worth the trip:",
            "",
            "2 notes:",
            "",
            "| Note | Level | Gold/kg | Lair.Danger |",
            "| --- | --- | --- | --- |",
            "| /Bestiary/Trolls.md | 5 | 25 | high |",
            "| /Bestiary/Secret.md | 9 |  |  |",
            "",
            "> [!note] The weak",
            "> 1 note:",
            ">",
            "> | Note |",
            "> | --- |",
            "> | /Bestiary/Goblins.md |",
            "",
            ":::aside Heavy",
            "1 note:",
            "",
            "| Note |",
            "| --- |",
            "| /Bestiary/Trolls.md |",
            ":::",
            "",
            'This query has a mistake: Line 1, column 11: Expected a #tag or a [[note]], found "nowhere"',
        ].join("\n"),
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
