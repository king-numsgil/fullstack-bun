// The starter notes a new space can begin with (server/starter/): a guide and a kitchen sink
// that shows every construct the notes know.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDatabase, type TestDatabase } from "@numsgil/framework/testing";
import { CONTAINERS, FENCES } from "../app/markdown/constructs.ts";
import { startServer } from "../server.ts";
import { EXAMPLES, KITCHEN_SINK_BODY } from "../server/starter/index.ts";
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
    expect(tree).toHaveLength(2 + EXAMPLES.length);
    expect(guide).toMatchObject({ parentId: null, tags: ["starter"], visibility: "private" });
    expect(sink).toMatchObject({ parentId: guide?.id, tags: ["starter"], visibility: "private" });
    for (const { title } of EXAMPLES) {
        expect(tree.find((note) => note.title === title)).toMatchObject({ parentId: sink?.id, tags: ["example"] });
    }
});

test("the kitchen sink uses every construct", () => {
    for (const { name } of CONTAINERS) {
        expect(KITCHEN_SINK_BODY).toMatch(new RegExp(`^:{3,}${name}\\b`, "m"));
    }
    for (const { name } of FENCES) {
        expect(KITCHEN_SINK_BODY).toMatch(new RegExp(`^\`{3,}${name}\\b`, "m"));
    }
});

test("the starter notes render: links resolve, and the kitchen sink computes what its text says", async () => {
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
    for (const mistake of [
        "This query has",
        "This vars block",
        "md-value-error",
        "This meter has",
        "This plot has",
        "This control block has",
        "Nothing to draw",
        "not computed here",
        "control-panel__error",
    ]) {
        expect(sink).not.toContain(mistake);
    }
    // Text in a cell, or a link to a member and its values (a list).
    const cells = (values: string[]) => values.map((value) => `<td>${value}</td>`).join("");
    const text = (html: string) => html.replace(/<[^>]+>/g, "");
    // Computed columns, sorted by how hurt each member is: Corin is at half.
    expect(sink).toContain("<th>Health</th><th>Health %</th><th>State</th><th>Shout</th><th>Letters</th>");
    expect(sink).toContain(cells(["9 / 18", "50", "fine", "SCHOLAR", "5"]));
    // where: level 4 or more, and ready or a W role; Corin is neither.
    const where = sink.match(/<ul class="md-query md-query-list">[\s\S]*?<\/ul>/g) ?? [];
    expect(where.map(text)).toContain("Ash Scout · readyBram Warden · restingDela Smith · ready");
    // A property naming a note: Dela's mentor.
    expect(sink).toContain(cells(["Bram", "Warden", "1"]));
    // Values of other notes, computed there with this note's functions.
    expect(sink).toContain(cells(["15", "45", "40", "89%"]));
    // this.MinLevel (4) keeps Bram, Dela and Ash.
    expect(where.map(text)).toContain("Bram 6Dela 5Ash 4");
    // Bars, richest first; the board's columns.
    expect(sink).toMatch(/Corin<\/a><span class="bar-list__track">.*?<span class="bar-list__value">210<\/span>/);
    expect(sink).toContain('<span class="md-kanban-name">ready</span><span class="kanban__count">2</span>');
    // Cards label each value with its column's name, or what `as` calls it; never a formula.
    expect(sink).toContain("<dt>Level</dt><dd>3</dd><dt>Gold after the heist</dt><dd>420</dd>");
    // Values in the text: the projectile at the stored Speed (25) and Angle (45).
    for (const value of ["63.7", "3.6", "24", "48", "3", "-1", "Hail, Dela!", "starter"]) {
        expect(sink).toContain(`<span class="md-value">${value}</span>`);
    }
    expect(sink).toContain("the lantern is lit");
    // The controls, at the stored values, disabled until the page's code enables them.
    expect(sink).toMatch(/<input type="range" [^>]*min="5" max="60" step="1" value="25" disabled/);
    expect(sink).toContain('aria-valuenow="45" aria-valuetext="45°"');
    expect(sink).toContain('role="switch" aria-checked="true" disabled');
    expect(sink).toContain('<option value="steady" selected>steady</option>');
    // Meters (Corin at half his health: a warning) and plots.
    expect(sink).toContain('aria-label="The shot, against a 250 m target" aria-valuenow="63.7"');
    expect(sink).toMatch(
        /Corin&#39;s health<\/span><span class="[^"]*">9 \/ 18<\/span><span class="meter__status[^"]*">.*?Warning/,
    );
    expect(sink).toContain("<title>Angle (°) 0 · Range (m) 0</title>");
    expect(sink).toContain('<span class="chart__end"');
    expect(sink).toContain("<title>Score 20 · Modifier 5</title>");
    // The page recomputes in the browser: every computed part is marked with its source.
    expect(sink).toContain('data-computed="value" data-source="Shot"');
    expect(sink).toContain('data-computed="plot" data-source="title: Range by angle');

    const guide = await html("Start here");
    expect(guide).toContain("<math");
    // The one link meant to show a note not written yet.
    expect(guide.match(/wikilink missing/g)).toHaveLength(1);
});
