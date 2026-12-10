// ```vars blocks (app/markdown/query/vars.ts), how they compute (app/markdown/compute/evaluate.ts),
// and `= values` in the text (app/markdown/inline-values.ts): parsing, reading values like
// properties, functions in their own note, and the limits that keep a note from running away.
import { expect, test } from "bun:test";
import { inlineValueSources, replaceInlineValues } from "../app/markdown/inline-values.ts";
import { definitionNameProblem, noteVars, parseVars, varsProblems } from "../app/markdown/query.ts";
import { MAX_DEPTH, type QueryContext } from "../app/markdown/compute/evaluate.ts";
import type { QueryNote } from "../app/markdown/compute/note.ts";
import { computeBody, evaluateQuery, evaluateValue, evaluateVars, selfNote } from "../app/markdown/compute/outcomes.ts";
import { renderMarkdown } from "../server/markdown.ts";

/** A note whose body is `vars` (one ```vars block), as the loader makes it. */
function note(id: string, title: string, vars: string[], properties: [string, string][] = []): QueryNote {
    const definitions = noteVars(["```vars", ...vars, "```"].join("\n")).definitions;
    return {
        id,
        title,
        tags: [],
        properties: properties.map(([key, value]) => ({ key, value })),
        parentId: null,
        created: "2026-12-09T10:00:00.000Z",
        updated: "2026-12-09T10:00:00.000Z",
        portraitUrl: null,
        href: `/n/${id}`,
        owner: "numsgil",
        ...(definitions.size > 0 ? { vars: definitions } : {}),
    };
}

const NOTES: QueryNote[] = [
    note(
        "S",
        "Snik",
        [
            "Encumbrance = Gold / Weight",
            "Speed = choice(Encumbrance > 20, 20, 30)",
            "// A function, and a value that calls it.",
            "double(x) =",
            "    x * 2",
            "Twice = double(Speed)",
            "scaled(Gold) = Gold * 2",
        ],
        [
            ["Gold", "100"],
            ["Weight", "4"],
        ],
    ),
    note("G", "Grik", [], [["Owner", "[[Snik]]"]]),
    note("P", "Physics", ["Rho = 1.225", "drag(v, cd) = 0.5 * pow(v, 2) * cd", "lift(v) = Rho * v"]),
    note("L", "Loop", ["a = b + 1", "b = a + 1", "c = default(a, 5)", "rec(n) = rec(n)", "R = rec(1)", "Fine = 1"]),
];
const context = (self: string | null = null): QueryContext => ({
    notes: NOTES,
    self: NOTES.find((n) => n.id === self) ?? null,
});
const cells = (query: string, self: string | null = null) => {
    const outcome = evaluateQuery(query, context(self));
    if (!outcome.ok) throw new Error(outcome.error);
    return Object.fromEntries(outcome.result.rows.map((row) => [row.note.title, row.cells]));
};

test("a block: values and functions, continued lines, comments; mistakes with their line", () => {
    const block = parseVars(
        ["// notes", "Speed = Level * 5", "", "drag(v, cd) =", "    v * cd", "", "Speed = 2", "1x = 3", "and = 1"].join(
            "\n",
        ),
    );
    expect(block.definitions.map((d) => [d.name, d.params, d.source])).toEqual([
        ["Speed", null, "Level * 5"],
        ["drag", ["v", "cd"], "v * cd"],
    ]);
    expect(block.mistakes.map((m) => m.message)).toEqual([
        "Line 7, column 1: Speed is defined twice",
        'Line 8, column 1: Unexpected "1"',
        'Line 9, column 1: "and" is a word of the language: choose another name',
    ]);
    expect(parseVars("round = 1").mistakes[0]!.message).toBe(
        "Line 1, column 1: round is a function of the language: choose another name",
    );
    expect(parseVars("Speed Level").mistakes[0]!.message).toBe('Line 1, column 7: Expected "=", found "Level"');
    expect(parseVars("Speed =").mistakes[0]!.message).toBe('Line 1, column 8: Expected what Speed is, after "="');
    expect(parseVars("f(a, a) = a").mistakes[0]!.message).toBe('Line 1, column 6: "a" is a parameter twice');
    expect(definitionNameProblem("hit_points")).toContain("letters and digits");
    expect(definitionNameProblem("this")).toContain("word of the language");
});

test("a note's blocks together, in callouts too; mistakes counted in the body", () => {
    const body = ["Intro", "```vars", "A = 1", "```", "> [!note] More", "> ```vars", "> B = A +", "> ```"].join("\n");
    const { definitions, mistakes } = noteVars(body);
    expect([...definitions.keys()]).toEqual(["a"]);
    expect(mistakes.map((m) => m.message)).toEqual(["Line 7, column 8: Expected a field or a value, found the end"]);
});

test("saving: no mistakes, no name that is a property's, no call to a function the note lacks", () => {
    const body = (lines: string[]) => ["```vars", ...lines, "```"].join("\n");
    expect(varsProblems(body(["Speed = Level * 5", "f(x) = x + Speed", "G = f(1)"]), ["Level"])).toEqual([]);
    expect(varsProblems("No vars here", ["anything"])).toEqual([]);
    expect(varsProblems(body(["Level = 3"]), ["level"])).toEqual([
        "Level is both a property and a vars name: rename one of them",
    ]);
    expect(varsProblems(body(["G = nope(1)", "f(x) = x", "H = f(1, 2)"]), [])).toEqual([
        'In a vars block, G: No function "nope"',
        "In a vars block, H: f takes 1 argument, found 2",
    ]);
    expect(varsProblems(body(["G = "]), [])).toEqual([
        'In a vars block: Line 2, column 5: Expected what G is, after "="',
    ]);
});

test("values read like properties: in queries, through links, with this, and in where and sort", () => {
    expect(cells('table Encumbrance, Speed, Twice where file.title = "Snik"').Snik).toEqual(["25", "20", "40"]);
    // A property naming a note leads to its values, computed there.
    expect(cells("table Owner.Speed, Owner.Twice where Owner").Grik).toEqual(["20", "40"]);
    // `this` and a link, from a query in another note.
    expect(cells('table this.Rho where file.title = "Snik"', "P").Snik).toEqual(["1.225"]);
    expect(cells('table [[Snik]].Encumbrance, [[Snik]].file.title where file.title = "Grik"').Grik).toEqual([
        "25",
        "Snik",
    ]);
    expect(Object.keys(cells("list where Speed = 20"))).toEqual(["Snik"]);
    expect(Object.keys(cells("list where Rho or Speed sort Encumbrance desc"))).toEqual(["Snik", "Physics"]);
});

test("functions: run in their own note with their arguments; another note's by a link or a property", () => {
    const grik = (expression: string) => cells(`table ${expression} where file.title = "Grik"`).Grik![0];
    expect(grik("[[Physics]].drag(10, 0.5)")).toBe("25");
    // The body reads its own note: Rho is Physics', wherever it is called from.
    expect(grik("[[Physics]].lift(2)")).toBe("2.45");
    // An argument hides a field of the same name.
    expect(grik("[[Snik]].scaled(3)")).toBe("6");
    expect(grik("Owner.double(21)")).toBe("42");
    // A function the note does not have, or called with too few arguments: nothing.
    expect(grik("[[Physics]].nope(1)")).toBe("");
    expect(grik("[[Physics]].drag(1)")).toBe("");
    // A value read as a function, a function read as a value: nothing.
    expect(grik("[[Physics]].Rho(1)")).toBe("");
    expect(grik("[[Physics]].drag")).toBe("");
    // The note's own functions, bare or with this, from a query in it: checked before it runs.
    expect(cells('table drag(2, 1), this.drag(2, 1) where file.title = "Grik"', "P").Grik).toEqual(["2", "2"]);
    expect(evaluateQuery("table drag(2)", context("P"))).toEqual({
        ok: false,
        error: "Line 1, column 7: drag takes 2 arguments, found 1",
    });
    expect(evaluateQuery("table drag(2, 1)", context())).toEqual({
        ok: false,
        error: 'Line 1, column 7: No function "drag"',
    });
});

test("a value or function that reaches itself is a cycle: nothing in queries, said in its block", () => {
    expect(cells('table [[Loop]].a, [[Loop]].c, [[Loop]].R, [[Loop]].Fine where file.title = "Grik"').Grik).toEqual([
        "",
        "",
        "",
        "1",
    ]);
    const loop = ["a = b + 1", "b = a + 1", "c = default(a, 5)", "rec(n) = rec(n)", "R = rec(1)", "Fine = 1"].join(
        "\n",
    );
    expect(evaluateVars(loop, context("L")).rows.map((row) => [row.label, row.value, row.error])).toEqual([
        ["a", null, "cycle: a → b → a"],
        ["b", null, "cycle: a → b → a"],
        ["c", null, "cycle: a → b → a"],
        ["rec(n)", null, null],
        // R is not in the cycle, but needs it.
        ["R", null, "cycle: rec → rec"],
        ["Fine", "1", null],
    ]);
});

/** A context over one note defining `lines`, the note being `this`. */
function alone(lines: string[]): QueryContext {
    const only = note("X", "Lab", lines);
    return { notes: [only], self: only };
}

test("limits: a budget of steps, a depth, a length of text; each gives nothing, said in the block", () => {
    // f25(1) calls f0 2^25 times: past the budget.
    const doubling = ["f0(x) = x + 1", ...Array.from({ length: 25 }, (_, i) => `f${i + 1}(x) = f${i}(x) + f${i}(x)`)];
    const slow = alone([...doubling, "Huge = f25(1)", "Small = f3(1)"]);
    const huge = [...doubling, "Huge = f25(1)", "Small = f3(1)"].join("\n");
    const rows = evaluateVars(huge, slow).rows;
    expect(rows.find((row) => row.label === "Huge")?.error).toBe("this takes too long to compute");

    // Small, on a fresh context: 2^3 calls.
    expect(evaluateValue("Small", alone([...doubling, "Small = f3(1)"]))).toEqual({ ok: true, text: "16" });

    // A chain longer than MAX_DEPTH.
    const chain = Array.from({ length: MAX_DEPTH + 5 }, (_, i) => `v${i} = v${i + 1}`);
    chain.push(`v${MAX_DEPTH + 5} = 7`);
    expect(evaluateValue("v0", alone(chain))).toEqual({
        ok: false,
        error: `more than ${MAX_DEPTH} values wait on each other`,
    });
    // Shorter chains are fine.
    expect(evaluateValue(`v${MAX_DEPTH}`, alone(chain))).toEqual({ ok: true, text: "7" });

    // A text doubled 20 times would be 10 million characters: nothing past the cap.
    const texts = ['s0 = "xxxxxxxxxx"', ...Array.from({ length: 20 }, (_, i) => `s${i + 1} = s${i} + s${i}`)];
    expect(evaluateValue("length(s10)", alone(texts))).toEqual({ ok: true, text: "10240" });
    expect(evaluateValue("s20", alone(texts))).toEqual({ ok: true, text: "" });
});

test("= values: computed in the note; mistakes are outcomes", () => {
    expect(evaluateValue("Encumbrance * 2", context("S"))).toEqual({ ok: true, text: "50" });
    expect(evaluateValue("double(4) + [[Physics]].Rho", context("S"))).toEqual({ ok: true, text: "9.225" });
    expect(evaluateValue("Level >", context("S"))).toEqual({
        ok: false,
        error: "Line 1, column 8: Expected a field or a value, found the end",
    });
    expect(evaluateValue("triple(1)", context("S"))).toEqual({
        ok: false,
        error: 'Line 1, column 1: No function "triple"',
    });
    // No note (a space's description): bare names read nothing, links still work.
    expect(evaluateValue("Gold", context())).toEqual({ ok: true, text: "" });
    expect(evaluateValue("[[Snik]].Speed", context())).toEqual({ ok: true, text: "20" });
});

test("this in the editor's Preview: the form's body defines its values, not the stored one's", () => {
    const self = selfNote(NOTES, { id: "S" }, ["```vars", "Encumbrance = Gold", "```"].join("\n"));
    const draft: QueryContext = { notes: NOTES, self };
    expect(evaluateValue("Encumbrance", draft)).toEqual({ ok: true, text: "100" });
    // Speed is gone from the draft.
    expect(evaluateValue("Speed", draft)).toEqual({ ok: true, text: "" });
    // Without a body, the stored note's.
    expect(evaluateValue("Speed", { notes: NOTES, self: selfNote(NOTES, { id: "S" }) })).toEqual({
        ok: true,
        text: "20",
    });
});

test("= values in the text: code spans starting with =, outside fences", () => {
    const text = [
        "Speed: `= Speed`, code: `x = 1`, ``= Twice``, empty: `=`",
        "```",
        "`= Hidden`",
        "```",
        "Unclosed ` = here",
    ].join("\n");
    expect(inlineValueSources(text)).toEqual(["Speed", "Twice"]);
    expect(replaceInlineValues(text, (source) => `<${source}>`)).toBe(
        ["Speed: <Speed>, code: `x = 1`, <Twice>, empty: `=`", "```", "`= Hidden`", "```", "Unclosed ` = here"].join(
            "\n",
        ),
    );
});

test("rendering: values in the text, computed from the body; a vars block shows only what fails", () => {
    const body = [
        "Snik moves `= Speed` ft, carries `= Missing`, and `= Level >` is wrong. Doubled: `= double(Encumbrance)`.",
        "",
        "```vars",
        "Encumbrance = Gold / Weight",
        "Speed = choice(Encumbrance > 20, 20, 30)",
        "double(x) = x * 2",
        "```",
    ].join("\n");
    const html = renderMarkdown(body, () => null, { computed: computeBody(NOTES, { id: "S" }, body) });
    expect(html).toContain('Snik moves <span class="md-value">20</span> ft');
    expect(html).toContain('carries <span class="md-value md-value-empty">—</span>');
    expect(html).toContain(
        '<code class="md-value-error" title="Line 1, column 8: Expected a field or a value, found the end">= Level &gt;</code>',
    );
    expect(html).toContain('Doubled: <span class="md-value">50</span>');
    // The block itself: nothing, the paragraph being all there is.
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Gold / Weight");
    expect(html.trim()).toEndWith("</p>");
    // A value that fails: the block's place says which and why.
    const looping = ["```vars", "a = b + 1", "b = a + 1", "Fine = 1", "```"].join("\n");
    const failing = renderMarkdown(looping, () => null, { computed: computeBody(NOTES, { id: "S" }, looping) });
    expect(failing).toContain("This vars block has problems");
    expect(failing).toContain("<code>a: cycle: a → b → a</code><br /><code>b: cycle: a → b → a</code>");
    expect(failing).not.toContain("Fine");
    // Without data (no context), values stay code.
    expect(renderMarkdown("`= Speed`", () => null)).toContain("<code>= Speed</code>");
});
