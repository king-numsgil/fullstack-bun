// The query language (app/markdown/query.ts) and how it runs (server/query/): which notes,
// in what order, and what each column shows.
import { expect, test } from "bun:test";
import {
    DATAVIEW_FILE_FIELDS,
    FILE_FIELDS,
    FUNCTIONS,
    fieldKey,
    parseQuery,
    propertyNameProblem,
    QueryError,
} from "../app/markdown/query.ts";
import { renderMarkdown } from "../server/markdown.ts";
import { execute } from "../app/markdown/compute/evaluate.ts";
import { IMPLEMENTATIONS } from "../app/markdown/compute/implementations.ts";
import { BUILTINS, type QueryNote } from "../app/markdown/compute/note.ts";
import { evaluateQuery, selfNote, type QueryOutcome } from "../app/markdown/compute/outcomes.ts";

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
const props = (entries: [string, string][]) => entries.map(([key, value]) => ({ key, value }));
const NOTES: QueryNote[] = [
    note("P", "Party", { properties: props([["MinLevel", "9"]]) }),
    note("A", "Aldric", {
        tags: ["character", "pc"],
        parentId: "P",
        properties: props([
            ["Class", "Fighter"],
            ["Level", "9"],
            ["HitPoints", "84"],
            ["Born", "1990-04-02"],
            ["Gold", "100"],
            ["Weight", "3"],
        ]),
    }),
    note("B", "Bryn", {
        tags: ["Character"],
        parentId: "P",
        properties: props([
            ["Class", "Wizard"],
            ["Level", "10"],
            ["Status", "dead"],
            ["Born", "1988-11-30"],
            ["Gold", "40"],
            ["Weight", "0"],
        ]),
    }),
    note("C", "Cassia", {
        tags: ["character", "npc"],
        // Ally twice: a list, one a link and one a plain title.
        properties: props([
            ["Class", "rogue"],
            ["Level", "3"],
            ["Title", "Duchess"],
            ["Tags", "spy"],
            ["Ally", "[[Aldric]]"],
            ["Ally", "Bryn"],
        ]),
        portraitUrl: "/img/c.png",
        owner: "bryn-player",
    }),
    note("T", "Tavern", {
        tags: ["place/inn"],
        parentId: "C",
        properties: props([
            ["Level", "high"],
            ["Owner", "[[cassia|the duchess]]"],
        ]),
    }),
];
const byId = (id: string | null) => NOTES.find((n) => n.id === id) ?? null;
const run = (source: string, self: string | null = null) =>
    execute(parseQuery(source), { notes: NOTES, self: byId(self) });
const titles = (source: string, self: string | null = null) => run(source, self).rows.map((row) => row.note.title);
/** Each row as its title and its cells. */
const cells = (source: string, self: string | null = null) =>
    Object.fromEntries(run(source, self).rows.map((row) => [row.note.title, row.cells]));
const mistake = (source: string) => {
    try {
        parseQuery(source);
    } catch (failure) {
        if (failure instanceof QueryError) return failure.message;
        throw failure;
    }
    throw new Error("No error");
};

test("parsing: the output and its fields, the clauses in any order", () => {
    const query = parseQuery(
        'TABLE Class, "Hit points" as HP, Level * 2\nSORT Level DESC, file.title\nWHERE Level >= 3\nFROM #character\nLIMIT 5',
    );
    expect(query.output).toBe("table");
    // A label: `as`, else the expression as written (a quoted name alone is that name).
    expect(query.columns.map((c) => c.label)).toEqual(["Class", "HP", "Level * 2"]);
    expect(query.sort.map((key) => key.descending)).toEqual([true, false]);
    expect(query.limit).toBe(5);
    expect(query.from).toEqual({ kind: "tag", tag: "character" });
    // No output named: a list.
    expect(parseQuery("from #x").output).toBe("list");
    expect(parseQuery("").output).toBe("list");
    // A label spread over lines reads as one.
    expect(parseQuery("table round(\n    Gold / Weight,\n    1\n)").columns[0]!.label).toBe(
        "round( Gold / Weight, 1 )",
    );
});

test("mistakes say what and where", () => {
    expect(mistake("list\nwhere Level =>= 3")).toBe('Line 2, column 14: Expected a field or a value, found ">="');
    expect(mistake("list\nfrom character")).toBe('Line 2, column 6: Expected a #tag or a [[note]], found "character"');
    expect(mistake("list\nlimit ten")).toBe('Line 2, column 7: Expected a whole number after "limit", found "ten"');
    expect(mistake('list where Class = "Fighter')).toBe("Line 1, column 20: This text has no closing quote");
    expect(mistake("from #x\ntable Class")).toBe('Line 2, column 1: "table" goes first, before the clauses');
    expect(mistake("list where (Level > 3")).toBe('Line 1, column 22: Expected ")"');
    // Functions: known by name, with the right number of arguments. A name the language does not
    // have is the note's own (a ```vars function), checked when the query runs (tests/vars.test.ts).
    expect(evaluateQuery("table frobnicate(Level)", { notes: NOTES, self: null })).toEqual({
        ok: false,
        error: 'Line 1, column 7: No function "frobnicate"',
    });
    expect(mistake("table Owner.round(Level)")).toBe(
        "Line 1, column 7: round is a function of the language, not of a note: write round(...) alone",
    );
    expect(mistake("table round()")).toBe("Line 1, column 7: round takes 1 to 2 arguments, found 0");
    expect(mistake("table lower(a, b)")).toBe("Line 1, column 7: lower takes 1 argument, found 2");
    expect(mistake("table min()")).toBe("Line 1, column 7: min takes at least 1 argument, found 0");
    expect(mistake("table round(Level")).toBe('Line 1, column 18: Expected ")"');
    // `this` alone names no field; a date needs quotes, or it would be a subtraction.
    expect(mistake("list where this")).toBe(
        'Line 1, column 12: "this" is the note the query is in: name one of its fields, like this.budget',
    );
    expect(mistake("list where Born < 1990-01-01")).toBe(
        'Line 1, column 19: A date goes in double quotes: "1990-01-01"',
    );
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
    expect(titles("where Level > -2 and Level < 4")).toEqual(["Cassia"]);
    // Property names ignore case.
    expect(titles("where hitpoints >= 80")).toEqual(["Aldric"]);
    expect(titles("where HITPOINTS >= 80")).toEqual(["Aldric"]);
    // A comparison is true or false, and compares like any value.
    expect(titles("where (Level > 9) = true")).toEqual(["Bryn"]);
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
    // Through a link too.
    expect(() => parseQuery("table Owner.file.titel")).toThrow('No field "file.titel"');
    // Known ones in any spelling, and Dataview's; properties are never checked.
    expect(() => parseQuery("table FILE.Created_At, file.ctime, file.cday, Whatever where Unknown")).not.toThrow();
});

test("every file. field and every function the parser knows has an implementation, and no other", () => {
    expect(Object.keys(BUILTINS).sort()).toEqual([...FILE_FIELDS, ...DATAVIEW_FILE_FIELDS].map(fieldKey).sort());
    expect(Object.keys(IMPLEMENTATIONS).sort()).toEqual(Object.keys(FUNCTIONS).sort());
});

test("a name without file. is always a property, even one called like a built-in", () => {
    expect(titles('where Title = "Duchess"')).toEqual(["Cassia"]);
    expect(titles('where title = "Cassia"')).toEqual([]);
    expect(titles('where tags = "spy"')).toEqual(["Cassia"]);
    expect(titles("where parent")).toEqual([]);
});

test("arithmetic: on numbers and text that looks like one; + joins text; nothing from nothing", () => {
    const party = cells('table Level * 2, Level - 1, Level + 1, Level % 4, "L" + Level, Level / 4 from [[Party]]');
    expect(party.Aldric).toEqual(["18", "8", "10", "1", "L9", "2.25"]);
    // Precedence: * before +, parentheses first, unary minus.
    expect(cells("table 1 + 2 * 3, (1 + 2) * 3, -Level, 2 * -3 from [[Party]]").Bryn).toEqual(["7", "9", "-10", "-6"]);
    // A minus between words is a subtraction, spaces or not.
    expect(cells("table Gold-Weight, Gold - Weight from [[Party]]").Aldric).toEqual(["97", "97"]);
    // Dividing by 0, text that is no number, or a missing field: an empty cell, never an error.
    expect(cells("table Gold / Weight, Class * 2, Status - 1 from [[Party]]").Bryn).toEqual(["", "", ""]);
    expect(cells('table "found " + Status from [[Party]]').Aldric).toEqual([""]);
    // No float noise.
    expect(cells("table 0.1 + 0.2 from [[Party]]").Aldric).toEqual(["0.3"]);
});

test("functions: numbers, text, lists and choices", () => {
    const aldric = cells(
        [
            "table round(Gold / Weight, 1), round(Gold / Weight), floor(Gold / Weight), ceil(Gold / Weight)",
            'abs(-Level), min(Level, 5), max(Level, Gold), number("18 years"), upper(Class), lower(Class)',
            'length(file.tags), length(Class), startswith(Class, "fig"), endswith(Class, "ER")',
            'replace(Class, "ight", "ast"), join(file.tags, " / "), string(Level * 2)',
            'choice(Level > 5, "veteran", "green"), default(Status, "alive"), default(Class, "none")',
            'contains(file.tags, "pc"), contains(Class, "IGH")',
        ].join(",\n") + '\nfrom [[Party]] where file.title = "Aldric"',
    ).Aldric;
    expect(aldric).toEqual([
        ...["33.3", "33", "33", "34"],
        ...["9", "5", "100", "18", "FIGHTER", "fighter"],
        ...["2", "7", "true", "true"],
        ...["Faster", "character / pc", "18"],
        ...["veteran", "alive", "Fighter"],
        ...["true", "true"],
    ]);
    // A function in where and in sort.
    expect(titles('where startswith(file.title, "b") or length(file.title) = 6')).toEqual([
        "Aldric",
        "Bryn",
        "Cassia",
        "Tavern",
    ]);
    // Fighter (7), Wizard (6), rogue (5).
    expect(titles("from #character sort length(Class) desc")).toEqual(["Aldric", "Bryn", "Cassia"]);
    // Missing values: a function that needs one gives nothing.
    expect(cells("table round(Status), upper(Status), length(Status) from [[Party]]").Aldric).toEqual(["", "", "0"]);
});

test("maths functions: powers, logarithms, trigonometry; nothing where there is no number", () => {
    const aldric = cells(
        [
            "table sqrt(Level), pow(Level, 2), pow(2, -1), round(exp(1), 4), ln(1), round(log(8, 2), 6), log10(1000)",
            "round(log(exp(2)), 6), round(pi(), 5), sin(0), round(cos(pi()), 6), round(tan(pi() / 4), 6)",
            "round(asin(1) * 2, 5), acos(1), round(atan(1) * 4, 5), round(atan2(1, 0) * 2, 5), sqrt(Level * Level)",
        ].join(",\n") + '\nfrom [[Party]] where file.title = "Aldric"',
    ).Aldric;
    expect(aldric).toEqual([
        ...["3", "81", "0.5", "2.7183", "0", "3", "3"],
        ...["2", "3.14159", "0", "-1", "1"],
        ...["3.14159", "0", "3.14159", "3.14159", "9"],
    ]);
    // No real answer (a negative root, the logarithm of 0, base 1), text, or a missing field: an empty cell.
    expect(
        cells("table sqrt(-1), ln(0), log(8, 1), asin(2), sqrt(Class), pow(Level, Status), ln(Status) from [[Party]]")
            .Aldric,
    ).toEqual(["", "", "", "", "", "", ""]);
    // In where and sort too.
    expect(titles("from #character where sqrt(Level) >= 3 sort pow(Level, 2) desc")).toEqual(["Bryn", "Aldric"]);
    expect(mistake("table pi(1)")).toBe("Line 1, column 7: pi takes 0 arguments, found 1");
});

test("a property written twice is a list", () => {
    expect(cells("table Ally, length(Ally) where Ally").Cassia).toEqual(["[[Aldric]], Bryn", "2"]);
    expect(titles('where Ally = "Bryn"')).toEqual(["Cassia"]);
});

test("following a link: a property naming a note reads that note's fields", () => {
    // [[cassia|the duchess]]: the title ignores case, the label is ignored.
    expect(cells("table Owner.Title, Owner.file.title, Owner.Level * 10 from #place").Tavern).toEqual([
        "Duchess",
        "Cassia",
        "30",
    ]);
    expect(titles("where Owner.Level < 5")).toEqual(["Tavern"]);
    // A list follows each link: a link or a plain title.
    expect(cells("table Ally.Level, sum(Ally.Level), Ally.Class where Ally").Cassia).toEqual([
        "9, 10",
        "19",
        "Fighter, Wizard",
    ]);
    // A value naming no note gives nothing.
    expect(cells("table Class.Level where Class").Aldric).toEqual([""]);
    // Chains: the Tavern's owner's allies.
    expect(cells("table Owner.Ally.Class from #place").Tavern).toEqual(["Fighter, Wizard"]);
});

test("this: the note the query is in, which never lists itself", () => {
    expect(titles("where Level >= this.MinLevel", "P")).toEqual(["Aldric", "Bryn"]);
    expect(cells("table this.file.title, Level - this.MinLevel from [[Party]]", "P").Bryn).toEqual(["Party", "1"]);
    // Outside a note (a space's front page): `this` has no fields.
    expect(titles("where Level >= this.MinLevel")).toEqual([]);
    // The editor's form, or an old version, stands in for what is stored.
    const self = selfNote(NOTES, { id: "P", properties: [{ key: "MinLevel", value: "10" }] });
    const outcome = evaluateQuery("where Level >= this.MinLevel", { notes: NOTES, self });
    expect(outcome.ok && outcome.result.rows.map((row) => row.note.title)).toEqual(["Bryn"]);
    // A note not saved yet: its own fields, and every stored note in the results.
    const unsaved = selfNote(NOTES, { id: null, title: "Draft", properties: [{ key: "MinLevel", value: "3" }] });
    const fresh = evaluateQuery("table this.file.title where Level >= this.MinLevel", { notes: NOTES, self: unsaved });
    expect(fresh.ok && fresh.result.rows.map((row) => [row.note.title, ...row.cells])).toEqual([
        ["Aldric", "Draft"],
        ["Bryn", "Draft"],
        ["Cassia", "Draft"],
    ]);
});

test("sort, limit, and never the note itself", () => {
    expect(titles("from #character sort Level desc")).toEqual(["Bryn", "Aldric", "Cassia"]);
    // Without the field: last, whichever the direction.
    // Ties (here, all those without it) by title.
    expect(titles("sort Status desc")).toEqual(["Bryn", "Aldric", "Cassia", "Party", "Tavern"]);
    expect(titles("sort file.title desc limit 2")).toEqual(["Tavern", "Party"]);
    expect(titles("from #character", "A")).toEqual(["Bryn", "Cassia"]);
    // By an expression; quoted, a name.
    expect(titles("from [[Party]] sort Gold / Weight desc")).toEqual(["Aldric", "Bryn"]);
    expect(titles('from #character sort "Level"')).toEqual(["Cassia", "Aldric", "Bryn"]);
});

test("evaluateQuery: a mistake is an outcome, not a throw", () => {
    expect(evaluateQuery("list from nowhere", { notes: NOTES, self: null })).toEqual({
        ok: false,
        error: 'Line 1, column 11: Expected a #tag or a [[note]], found "nowhere"',
    });
});

test("property names: letters and digits, starting with a letter", () => {
    for (const name of ["status", "Status", "hitPoints", "HP2"]) expect(propertyNameProblem(name)).toBeNull();
    for (const name of ["Hit points", "hit-points", "hit_points", "2fast", ""]) {
        expect(propertyNameProblem(name)).toBe(
            `"${name}" cannot be a property's name: use letters and digits, starting with a letter (like hitPoints)`,
        );
    }
});

test("rendering: list, table and cards; an empty result; a mistake", () => {
    const render = (source: string, self: string | null = null) => {
        const body = `\`\`\`query\n${source}\n\`\`\``;
        const queries = new Map<string, QueryOutcome>([[source, { ok: true, result: run(source, self) }]]);
        return renderMarkdown(body, () => null, { computed: { queries, inline: new Map(), blocks: new Map() } });
    };
    expect(render("list Class from [[Party]]")).toBe(
        '<ul class="md-query md-query-list"><li><a href="/n/A">Aldric</a> <span class="md-query-values">Fighter</span></li><li><a href="/n/B">Bryn</a> <span class="md-query-values">Wizard</span></li></ul>\n',
    );
    const table = render("table Class, HitPoints as HP, round(Gold / Weight, 1) from [[Party]]");
    expect(table).toContain("<th>Note</th><th>Class</th><th>HP</th><th>round(Gold / Weight, 1)</th>");
    expect(table).toContain('<td><a href="/n/A">Aldric</a></td><td>Fighter</td><td>84</td><td>33.3</td>');
    expect(table).toContain('<td><a href="/n/B">Bryn</a></td><td>Wizard</td><td></td><td></td>');
    const cards = render('cards Class, Level * 2 as Double where file.title = "Cassia"');
    expect(cards).toContain('<img class="md-query-card-portrait" src="/img/c.png"');
    expect(cards).toContain("<dt>Class</dt><dd>rogue</dd><dt>Double</dt><dd>6</dd>");
    expect(cards).toContain('<span class="md-query-card-tags">character · npc</span>');
    expect(render('list where file.title = "Nobody"')).toContain("No notes match this query.");
    expect(render('table Title, file.owner as Owner where Title = "Duchess"')).toContain(
        '<td><a href="/n/C">Cassia</a></td><td>Duchess</td><td>bryn-player</td>',
    );
    // Values are escaped like everything else.
    expect(render('table "<b>" + Class where Class = "rogue"')).toContain("<td>&lt;b&gt;rogue</td>");

    const broken = renderMarkdown("```query\nlist from nowhere\n```", () => null, {
        computed: {
            queries: new Map([["list from nowhere", { ok: false, error: "Line 1, column 11: oops <b>" }]]),
            inline: new Map(),
            blocks: new Map(),
        },
    });
    expect(broken).toContain("This query has a mistake");
    expect(broken).toContain("oops &lt;b&gt;");
});
