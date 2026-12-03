// The query language (app/markdown/query.ts) and how it selects notes (server/query/evaluate.ts).
import { expect, test } from "bun:test";
import { DATAVIEW_FILE_FIELDS, FILE_FIELDS, fieldKey, parseQuery, QueryError } from "../app/markdown/query.ts";
import { renderMarkdown } from "../server/markdown.ts";
import { BUILTINS, select, type QueryNote } from "../server/query/evaluate.ts";
import type { QueryResults } from "../server/query/run.ts";

/** A small space: a party of characters, a place, and the note that holds the party. */
function note(id: string, title: string, more: Partial<QueryNote> = {}): QueryNote {
    return {
        id,
        title,
        tags: [],
        properties: [],
        parentId: null,
        created: "2026-12-01T10:00:00.000Z",
        updated: "2026-12-01T10:00:00.000Z",
        portraitUrl: null,
        href: `/n/${id}`,
        owner: "numsgil",
        ...more,
    };
}
const props = (entries: Record<string, string>) => Object.entries(entries).map(([key, value]) => ({ key, value }));
const NOTES: QueryNote[] = [
    note("P", "Party"),
    note("A", "Aldric", {
        tags: ["character", "pc"],
        parentId: "P",
        properties: props({ Class: "Fighter", Level: "9", "Hit points": "84", Born: "1990-04-02" }),
    }),
    note("B", "Bryn", {
        tags: ["Character"],
        parentId: "P",
        properties: props({ Class: "Wizard", Level: "10", Status: "dead", Born: "1988-11-30" }),
    }),
    note("C", "Cassia", {
        tags: ["character", "npc"],
        properties: props({ Class: "rogue", Level: "3", Title: "Duchess", Tags: "spy" }),
        portraitUrl: "/img/c.png",
        owner: "bryn-player",
    }),
    note("T", "Tavern", { tags: ["place/inn"], parentId: "C", properties: props({ Level: "high" }) }),
];
const titles = (source: string, self: string | null = null) =>
    select(parseQuery(source), NOTES, self).map((n) => n.title);

test("parsing: the output and its fields, the clauses in any order", () => {
    const query = parseQuery(
        'TABLE Class, "Hit points" as HP\nSORT Level DESC, file.title\nWHERE Level >= 3\nFROM #character\nLIMIT 5',
    );
    expect(query.output).toBe("table");
    expect(query.columns).toEqual([
        { field: "Class", label: "Class" },
        { field: "Hit points", label: "HP" },
    ]);
    expect(query.sort).toEqual([
        { field: "Level", descending: true },
        { field: "file.title", descending: false },
    ]);
    expect(query.limit).toBe(5);
    expect(query.from).toEqual({ kind: "tag", tag: "character" });
    // No output named: a list.
    expect(parseQuery("from #x").output).toBe("list");
    expect(parseQuery("").output).toBe("list");
});

test("mistakes say what and where", () => {
    const error = (source: string) => {
        try {
            parseQuery(source);
        } catch (failure) {
            if (failure instanceof QueryError) return failure.message;
            throw failure;
        }
        throw new Error("No error");
    };
    expect(error("list\nwhere Level =>= 3")).toBe('Line 2, column 14: Expected a field or a value, found ">="');
    expect(error("list\nfrom character")).toBe('Line 2, column 6: Expected a #tag or a [[note]], found "character"');
    expect(error("list\nlimit ten")).toBe('Line 2, column 7: Expected a whole number after "limit", found "ten"');
    expect(error('list where Class = "Fighter')).toBe("Line 1, column 20: This text has no closing quote");
    expect(error("from #x\ntable Class")).toBe('Line 2, column 1: "table" goes first, before the clauses');
    expect(error("list where (Level > 3")).toBe('Line 1, column 22: Expected ")"');
});

test("from: tags (ignoring case, sub-tags included), notes inside a note, and, or, not", () => {
    expect(titles("from #character")).toEqual(["Aldric", "Bryn", "Cassia"]);
    expect(titles("from #place")).toEqual(["Tavern"]);
    expect(titles("from [[party]]")).toEqual(["Aldric", "Bryn"]);
    // Inside at any depth: the Tavern is inside Cassia.
    expect(titles("from [[Cassia]]")).toEqual(["Tavern"]);
    expect(titles("from #character and -[[Party]]")).toEqual(["Cassia"]);
    expect(titles("from #pc or #npc")).toEqual(["Aldric", "Cassia"]);
    expect(titles("from #character and not (#pc or #npc)")).toEqual(["Bryn"]);
});

test("where: numbers as numbers, dates as dates, text ignoring case; missing fields never match", () => {
    // "10" > "9" as numbers; "high" is not a number, so it compares as text and loses to "3".
    expect(titles("where Level > 8")).toEqual(["Aldric", "Bryn"]);
    expect(titles('where Born < "1990-01-01"')).toEqual(["Bryn"]);
    expect(titles('where class = "FIGHTER"')).toEqual(["Aldric"]);
    expect(titles('where Status != "dead" and Class')).toEqual(["Aldric", "Cassia"]);
    expect(titles('where Status = "alive"')).toEqual([]);
    // Property names ignore case, spaces, - and _.
    expect(titles("where hit-points >= 80")).toEqual(["Aldric"]);
    expect(titles("where hit_points >= 80")).toEqual(["Aldric"]);
});

test("where: like matches the whole value with % and _, ignoring case; on tags, any tag", () => {
    expect(titles('where file.title like "a%"')).toEqual(["Aldric"]);
    expect(titles('where file.title like "%N"')).toEqual(["Bryn", "Tavern"]);
    expect(titles('where file.title like "%r%"')).toEqual(["Aldric", "Bryn", "Party", "Tavern"]);
    expect(titles('where file.title like "Br_n"')).toEqual(["Bryn"]);
    expect(titles('where file.title like "Br_"')).toEqual([]);
    expect(titles('where file.title like "Bryn"')).toEqual(["Bryn"]);
    // Characters regular expressions treat apart are plain text.
    expect(titles('where file.title like "Br.n"')).toEqual([]);
    expect(titles('where file.tags like "n%"')).toEqual(["Cassia"]);
    expect(titles('where file.tags like "place/%"')).toEqual(["Tavern"]);
    expect(titles('where not file.title like "%i%"')).toEqual(["Bryn", "Party", "Tavern"]);
});

test("where: contains for text and tags; the file.* fields, Dataview's names too", () => {
    expect(titles('where Class contains "iz"')).toEqual(["Bryn"]);
    expect(titles("where file.tags contains #npc")).toEqual(["Cassia"]);
    expect(titles('where file.tags contains "PC"')).toEqual(["Aldric"]);
    expect(titles('where file.name = "tavern"')).toEqual(["Tavern"]);
    expect(titles('where file.parent = "Party"')).toEqual(["Aldric", "Bryn"]);
    expect(titles('where file.createdAt >= "2026-12-01"')).toHaveLength(5);
    expect(titles('where file.created_at >= "2026-12-01" and file.ctime = file.createdAt')).toHaveLength(5);
    expect(titles('where file.cday = "2026-12-01"')).toHaveLength(5);
    expect(titles('where file.owner = "bryn-player"')).toEqual(["Cassia"]);
});

test("an unknown file. name is a mistake, wherever it is", () => {
    const message =
        'No field "file.titel": file. has file.title, file.tags, file.createdAt, file.updatedAt, file.parent, file.owner';
    expect(() => parseQuery('list where file.titel = "x"')).toThrow(`Line 1, column 12: ${message}`);
    expect(() => parseQuery("table Class, file.titel")).toThrow(`Line 1, column 14: ${message}`);
    expect(() => parseQuery("list\nsort file.titel")).toThrow(`Line 2, column 6: ${message}`);
    expect(() => parseQuery('table "file.nothing"')).toThrow('No field "file.nothing"');
    // Known ones in any spelling, and Dataview's; properties are never checked.
    expect(() => parseQuery("table FILE.Created_At, file.ctime, file.cday, Whatever where Unknown")).not.toThrow();
});

test("every file. field the parser knows has a value, and no other", () => {
    expect(Object.keys(BUILTINS).sort()).toEqual([...FILE_FIELDS, ...DATAVIEW_FILE_FIELDS].map(fieldKey).sort());
});

test("a name without file. is always a property, even one called like a built-in", () => {
    expect(titles('where Title = "Duchess"')).toEqual(["Cassia"]);
    expect(titles('where title = "Cassia"')).toEqual([]);
    expect(titles('where tags = "spy"')).toEqual(["Cassia"]);
    expect(titles("where parent")).toEqual([]);
});

test("sort, limit, and never the note itself", () => {
    expect(titles("from #character sort Level desc")).toEqual(["Bryn", "Aldric", "Cassia"]);
    // Without the field: last, whichever the direction.
    // Ties (here, all those without it) by title.
    expect(titles("sort Status desc")).toEqual(["Bryn", "Aldric", "Cassia", "Party", "Tavern"]);
    expect(titles("sort file.title desc limit 2")).toEqual(["Tavern", "Party"]);
    expect(titles("from #character", "A")).toEqual(["Bryn", "Cassia"]);
});

test("rendering: list, table and cards; an empty result; a mistake", () => {
    const render = (source: string, self: string | null = null) => {
        const body = `\`\`\`query\n${source}\n\`\`\``;
        const query = parseQuery(source);
        const results: QueryResults = new Map([
            [
                source,
                { ok: true, query, notes: select(query, NOTES, self), byId: new Map(NOTES.map((n) => [n.id, n])) },
            ],
        ]);
        return renderMarkdown(body, () => null, { queries: results });
    };
    expect(render("list Class from [[Party]]")).toBe(
        '<ul class="md-query md-query-list"><li><a href="/n/A">Aldric</a> <span class="md-query-values">Fighter</span></li><li><a href="/n/B">Bryn</a> <span class="md-query-values">Wizard</span></li></ul>\n',
    );
    const table = render('table Class, "Hit points" as HP from [[Party]]');
    expect(table).toContain("<th>Note</th><th>Class</th><th>HP</th>");
    expect(table).toContain('<td><a href="/n/A">Aldric</a></td><td>Fighter</td><td>84</td>');
    const cards = render('cards Class where file.title = "Cassia"');
    expect(cards).toContain('<img class="md-query-card-portrait" src="/img/c.png"');
    expect(cards).toContain("<dt>Class</dt><dd>rogue</dd>");
    expect(cards).toContain('<span class="md-query-card-tags">character · npc</span>');
    expect(render('list where file.title = "Nobody"')).toContain("No notes match this query.");
    expect(render('table Title, file.owner as Owner where Title = "Duchess"')).toContain(
        '<td><a href="/n/C">Cassia</a></td><td>Duchess</td><td>bryn-player</td>',
    );

    const broken = renderMarkdown("```query\nlist from nowhere\n```", () => null, {
        queries: new Map([["list from nowhere", { ok: false, error: "Line 1, column 11: oops <b>" }]]),
    });
    expect(broken).toContain("This query has a mistake");
    expect(broken).toContain("oops &lt;b&gt;");
});
