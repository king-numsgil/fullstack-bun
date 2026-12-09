// The starter notes a new space can begin with (server/starter/): a guide and a kitchen sink
// that shows every construct the notes know.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { CONTAINERS, FENCES } from "../app/markdown/constructs.ts";
import { startServer } from "../server.ts";
import { KITCHEN_SINK_BODY } from "../server/starter/index.ts";
import { call, fakeDiscord, signUp, type TestUser } from "./auth-helpers.ts";

let database: TestDatabase;
let server: ReturnType<typeof startServer>;
let owner: TestUser;

async function as<T>(key: string, input?: unknown): Promise<T> {
    const response = await call(server.url, owner, key, input);
    if (!response.ok) {
        throw new Error(`${key}: ${response.status} ${await response.text()}`);
    }
    return response.json() as Promise<T>;
}

interface TreeNote {
    id: string;
    title: string;
    parentId: string | null;
    tags: string[];
    visibility: string;
}

beforeAll(async () => {
    database = await createTestDatabase();
    server = startServer({ port: 0, db: database.db, discord: fakeDiscord.login });
    owner = await signUp(server.url);
});

afterAll(async () => {
    await server.stop(true);
    await database.drop();
});

test("a space starts empty, unless asked for the guide", async () => {
    const empty = await as<{ id: string }>("spaces.create", { name: "Empty" });
    expect(await as<TreeNote[]>("notes.tree", { spaceId: empty.id })).toEqual([]);

    const guided = await as<{ id: string }>("spaces.create", { name: "Guided", starter: true });
    const tree = await as<TreeNote[]>("notes.tree", { spaceId: guided.id });
    const guide = tree.find((note) => note.title === "Start here");
    const sink = tree.find((note) => note.title === "Kitchen sink");
    expect(tree).toHaveLength(2);
    expect(guide).toMatchObject({ parentId: null, tags: ["starter"], visibility: "private" });
    expect(sink).toMatchObject({ parentId: guide?.id, tags: ["starter"], visibility: "private" });
});

test("the kitchen sink uses every construct", () => {
    for (const { name } of CONTAINERS) {
        expect(KITCHEN_SINK_BODY).toMatch(new RegExp(`^:{3,}${name}\\b`, "m"));
    }
    for (const { name } of FENCES) {
        expect(KITCHEN_SINK_BODY).toMatch(new RegExp(`^\`{3,}${name}\\b`, "m"));
    }
});

test("the starter notes render: links resolve, the query finds the guide", async () => {
    const space = await as<{ id: string }>("spaces.create", { name: "Rendered", starter: true });
    const tree = await as<TreeNote[]>("notes.tree", { spaceId: space.id });
    const html = async (title: string) => {
        const id = tree.find((note) => note.title === title)?.id;
        return (await as<{ html: string }>("notes.get", { noteId: id })).html;
    };
    const sink = await html("Kitchen sink");
    for (const piece of ["md-infobox", "md-columns", "md-tabs", "md-aside", "md-query-table", "<math", "<table"]) {
        expect(sink).toContain(piece);
    }
    expect(sink).toContain(">Start here<");
    expect(sink).not.toContain("wikilink missing");
    expect(sink).not.toContain("This query has a mistake");
    // Its queries show what its text says: computed values, a field of the note `Next` names,
    // and the guide kept by `this.MinReading`.
    const row = (cells: string[]) => cells.map((cell) => `<td>${cell}</td>`).join("");
    expect(sink).toContain("<th>Minutes</th><th>Seconds</th><th>upper(Status)</th><th>Letters</th><th>Read</th>");
    expect(sink).toContain(row(["3", "180", "GUIDE", "10", "short"]));
    expect(sink).toContain(row(["Kitchen sink", "example"]));
    expect(sink).toContain('>Start here</a> <span class="md-query-values">3</span></li>');
    // Its vars block and the values in its text: the guide's Reading is 3.
    expect(sink).not.toContain("This vars block");
    expect(sink).not.toContain("md-value-error");
    expect(sink).toContain(
        '<tr><th scope="row">Seconds</th><td><code>[[Start here]].Reading * 60</code></td><td>180</td></tr>',
    );
    expect(sink).toContain(
        'takes <span class="md-value">180</span> seconds to read, at <span class="md-value">200</span> words',
    );
    // What draws: bars and a board from queries, a meter, a plot.
    for (const mistake of ["This meter has", "This plot has", "Nothing to draw", "not computed here"]) {
        expect(sink).not.toContain(mistake);
    }
    expect(sink).toContain('<span class="bar-list__value">3</span>');
    expect(sink).toContain('<span class="md-kanban-name">guide</span><span class="kanban__count">1</span>');
    expect(sink).toContain('aria-label="Reading the guide" aria-valuenow="3" aria-valuemin="0" aria-valuemax="10"');
    expect(sink).toContain("<title>Words 900 · Words a minute 300</title>");

    const guide = await html("Start here");
    expect(guide).toContain("<math");
    // The one link meant to show a note not written yet.
    expect(guide.match(/wikilink missing/g)).toHaveLength(1);
});
