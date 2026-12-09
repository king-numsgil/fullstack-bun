// What draws values for people: ```meter and ```plot (app/markdown/compute/meter.ts, plot.ts),
// their `key: value` settings (settings.ts), and the `bars` and `kanban` query outputs
// (outputs.ts), all in the design system's recipes.
import { expect, test } from "bun:test";
import type { QueryContext } from "../app/markdown/compute/evaluate.ts";
import { evaluateMeters, metersHtml } from "../app/markdown/compute/meter.ts";
import type { QueryNote } from "../app/markdown/compute/note.ts";
import { computeBody, evaluateQuery } from "../app/markdown/compute/outcomes.ts";
import { OUTPUTS } from "../app/markdown/compute/outputs.ts";
import { evaluatePlot, plotHtml, ticks } from "../app/markdown/compute/plot.ts";
import { parseSettings } from "../app/markdown/compute/settings.ts";
import { noteVars, parseQuery, QueryError } from "../app/markdown/query.ts";
import { renderMarkdown } from "../server/markdown.ts";

function note(id: string, title: string, properties: [string, string][], vars: string[] = []): QueryNote {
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
        owner: null,
        ...(definitions.size > 0 ? { vars: definitions } : {}),
    };
}

const NOTES: QueryNote[] = [
    note(
        "S",
        "Snik",
        [
            ["HP", "9"],
            ["MaxHP", "30"],
            ["Load", "45"],
            ["Status", "doing"],
            ["Gold", "100"],
        ],
        ["MaxLoad = 50", "Fuel = 2", "half(v) = v / 2", "Loop = Loop + 1"],
    ),
    note("G", "Grik", [
        ["Status", "todo"],
        ["Gold", "40"],
    ]),
    note("B", "Bryn", [
        ["Status", "doing"],
        ["Gold", "lots"],
    ]),
    note("P", "Physics", [], ["drag(v, cd) = 0.5 * pow(v, 2) * cd"]),
    note("N", "Nobody", [["Gold", "-5"]]),
];
const in_ = (id: string | null): QueryContext => ({ notes: NOTES, self: NOTES.find((n) => n.id === id) ?? null });

test("settings: key: value lines, items between blank lines, mistakes with their line", () => {
    const spec = {
        label: { kind: "text" },
        value: { kind: "expression", required: true },
        n: { kind: "count" },
    } as const;
    const parsed = parseSettings(
        ["label: Load: heavy", "value: [[Snik]].Load", "", "// note", "VALUE: 1 + 2", "n: 4"].join("\n"),
        spec,
        "a thing",
    );
    expect(parsed.mistakes).toEqual([]);
    expect(parsed.items.map((item) => [item.line, [...item.values.keys()]])).toEqual([
        [1, ["label", "value"]],
        [5, ["value", "n"]],
    ]);
    expect(parsed.items[0]!.values.get("label")).toEqual({ kind: "text", text: "Load: heavy" });
    const lines = ["maks: 3", "value: (1", "value: 2", "value: 3", "n: two", "nonsense", "label:"];
    expect(parseSettings(lines.join("\n"), spec, "a thing").mistakes).toEqual([
        'Line 1: a thing has no setting "maks" (it has label, value, n)',
        'Line 2, column 10: Expected ")"',
        // Line 2 set nothing, so line 3 is the first value.
        "Line 4: value is set twice",
        'Line 5: n is a whole number, found "two"',
        'Line 6: Expected "name: value", found "nonsense"',
        "Line 7: label has no value",
    ]);
    expect(parseSettings("label: x", spec, "a thing").mistakes).toEqual(["Line 1: a thing needs value"]);
    // One item for the whole block, blank lines or not.
    expect(parseSettings("value: 1\n\nn: 2", spec, "a thing", true).items).toHaveLength(1);
});

test("meters: computed in the note, a level past warn or danger, low values bad when danger is below warn", () => {
    const content = [
        "label: Load",
        "value: Load",
        "max: MaxLoad",
        "warn: 40",
        "danger: 48",
        "unit: kg",
        "",
        "label: Health",
        "value: HP",
        "max: MaxHP",
        "warn: 15",
        "danger: 5",
        "",
        "value: Fuel",
        "min: 1",
        "max: 11",
        "",
        "label: Broken",
        "value: Loop",
        "max: 10",
        "",
        "label: Text",
        "value: Status",
        "max: 10",
    ].join("\n");
    const { meters, mistakes } = evaluateMeters(content, in_("S"));
    expect(mistakes).toEqual([]);
    expect(meters.map((m) => [m.label, m.text, m.fraction, m.level, m.error])).toEqual([
        ["Load", "45 / 50 kg", 0.9, "warn", null],
        // 9 is below warn (15), above danger (5): low values are bad here.
        ["Health", "9 / 30", 0.3, "warn", null],
        // The label defaults to the value as written; min moves the start.
        ["Fuel", "2 / 11", 0.1, "ok", null],
        ["Broken", "—", null, "ok", "value: cycle: Loop → Loop"],
        ["Text", "— / 10", null, "ok", null],
    ]);

    const html = metersHtml(evaluateMeters(content, in_("S")));
    expect(html).toContain('role="meter" aria-label="Load" aria-valuenow="45" aria-valuemin="0" aria-valuemax="50"');
    expect(html).toContain('class="meter__fill meter__fill--level_mid" style="width: 90%"');
    // A level shows an icon and a word, never color alone.
    expect(html).toMatch(
        /<span class="meter__status meter__status--level_mid"><svg[^>]*aria-hidden="true">.*?<\/svg>Warning<\/span>/,
    );
    expect(metersHtml(evaluateMeters("value: HP\nmax: 10\ndanger: 8", in_("S")))).toContain("Danger</span>");

    // Mistakes: the block's, or a call the note cannot make.
    expect(evaluateMeters("value: HP", in_("S")).mistakes).toEqual(["Line 1: a meter needs max"]);
    expect(evaluateMeters("value: triple(HP)\nmax: 3", in_("S")).meters[0]!.error).toBe('value: No function "triple"');
    expect(metersHtml(evaluateMeters("value: HP", in_("S")))).toContain("This meter has a mistake");
});

test("plots: an expression in x, sampled; gaps where it has no value; errors said", () => {
    const outcome = evaluatePlot("title: Halves\ny: half(x)\nfrom: 0\nto: 10\nsamples: 6", in_("S"));
    expect(outcome.error).toBeNull();
    expect(outcome.points).toEqual([0, 2, 4, 6, 8, 10].map((x) => ({ x, y: x / 2 })));
    // Another note's function, x read first as the argument; the default 60 samples.
    expect(evaluatePlot("y: [[Physics]].drag(x, 1)\nto: 10", in_("G")).points.at(-1)).toEqual({ x: 10, y: 50 });
    expect(evaluatePlot("y: x\nto: 1", in_(null)).points).toHaveLength(60);
    expect(evaluatePlot("y: x\nto: 1\nsamples: 9999", in_(null)).points).toHaveLength(500);
    // sqrt has no value below 0: gaps.
    const gaps = evaluatePlot("y: sqrt(x)\nfrom: -2\nto: 2\nsamples: 5", in_(null)).points.map((p) => p.y);
    expect(gaps.map((y) => (y === null ? null : Math.round(y * 1000) / 1000))).toEqual([null, null, 0, 1, 1.414]);

    expect(evaluatePlot("y: x\nfrom: 3\nto: 3", in_(null)).error).toBe(
        "from and to are the same: there is nothing to draw",
    );
    expect(evaluatePlot("y: x\nto: Status", in_("S")).error).toBe("to is not a number");
    expect(evaluatePlot("y: nope(x)\nto: 1", in_("S")).error).toBe('No function "nope"');
    expect(evaluatePlot("y: x + Loop\nto: 1", in_("S")).error).toBe("y at x = 0: cycle: Loop → Loop");
    expect(evaluatePlot("to: 1", in_(null)).mistakes).toEqual(["Line 1: a plot needs y"]);
    expect(evaluatePlot("", in_(null)).mistakes).toEqual(["Line 1: a plot needs y and to"]);
});

test("ticks: round steps covering the range", () => {
    expect(ticks(0, 50)).toEqual({ values: [0, 10, 20, 30, 40, 50], decimals: 0 });
    expect(ticks(0, 1)).toEqual({ values: [0, 0.2, 0.4, 0.6, 0.8, 1], decimals: 1 });
    expect(ticks(-3, 7).values).toEqual([-2, 0, 2, 4, 6]);
});

test("a plot's HTML: the chart recipe, ticks as text, a hover title per sample, a table view", () => {
    const html = plotHtml(
        evaluatePlot("title: Halves\ny: half(x)\nto: 10\nsamples: 3\nxLabel: Speed\nyLabel: Half", in_("S")),
    );
    expect(html).toContain('<figure class="chart__root">');
    expect(html).toContain('<span class="chart__title">Halves</span><span class="chart__axisLabel">Half</span>');
    expect(html).toContain('<path class="chart__line" d="M0.0 1000.0L500.0 500.0L1000.0 0.0"/>');
    expect(html).toContain('<span class="chart__yTick" style="top: 100%">0</span>');
    expect(html).toContain('<span class="chart__xTick" style="left: 40%">4</span>');
    expect(html).toContain("<title>Speed 5 · Half 2.5</title>");
    expect(html).toContain('<span class="chart__end" style="top: 0%">5</span>');
    expect(html).toContain('role="img" aria-label="Halves, from Speed 0 to 10"');
    expect(html).toContain("<tr><td data-num>10</td><td data-num>5</td></tr>");
    // A gap breaks the line into pieces.
    expect(plotHtml(evaluatePlot("y: sqrt(x)\nfrom: -1\nto: 1\nsamples: 3", in_(null)))).toContain(
        'd="M500.0 1000.0L1000.0 0.0"',
    );
    // Nothing to draw, or a mistake.
    expect(plotHtml(evaluatePlot("y: Status\nto: 1", in_("S")))).toContain("Nothing to draw: y has no value anywhere");
    expect(plotHtml(evaluatePlot("y: x", in_(null)))).toContain("This plot has a mistake");
});

test("bars and kanban: parsed with their values, drawn in the design system's recipes", () => {
    const mistake = (source: string) => {
        try {
            parseQuery(source);
        } catch (error) {
            if (error instanceof QueryError) return error.message;
            throw error;
        }
        return "no mistake";
    };
    expect(mistake("bars")).toBe('Line 1, column 1: bars shows one value per note, like "bars Gold / Weight": found 0');
    expect(mistake("bars Gold, HP")).toBe(
        'Line 1, column 1: bars shows one value per note, like "bars Gold / Weight": found 2',
    );
    expect(mistake("kanban")).toBe(
        'Line 1, column 1: kanban needs the value to group the notes by, like "kanban Status"',
    );

    const run = (source: string) => {
        const outcome = evaluateQuery(source, in_(null));
        if (!outcome.ok) throw new Error(outcome.error);
        return OUTPUTS[outcome.result.query.output](outcome.result);
    };
    const bars = run("bars Gold sort Gold desc");
    // Against the largest; text and a negative value have no bar, a missing one is a dash.
    expect(bars).toContain(
        '<li class="bar-list__row" title="Snik: Gold 100"><a class="bar-list__label" href="/n/S">Snik</a><span class="bar-list__track"><span class="bar-list__fill" style="width: 100%"></span></span><span class="bar-list__value">100</span></li>',
    );
    expect(bars).toContain('style="width: 40%"></span></span><span class="bar-list__value">40</span>');
    expect(bars).toContain('style="width: 0%"></span></span><span class="bar-list__value">lots</span>');
    expect(bars).toContain('style="width: 0%"></span></span><span class="bar-list__value">-5</span>');
    expect(bars).toContain('style="width: 0%"></span></span><span class="bar-list__value">—</span>');

    const board = run("kanban Status, Gold");
    const columns = [
        ...board.matchAll(/<span class="md-kanban-name">([^<]*)<\/span><span class="kanban__count">(\d+)<\/span>/g),
    ].map((match) => [match[1], match[2]]);
    // In the language's order, notes without a value last.
    expect(columns).toEqual([
        ["doing", "2"],
        ["todo", "1"],
        ["None", "2"],
    ]);
    expect(board).toContain(
        '<a class="kanban__card" href="/n/S"><span class="kanban__cardTitle">Snik</span><span class="kanban__cardValues">100</span></a>',
    );
});

test("rendering a note: meters and plots computed with the body, its own vars included", () => {
    const body = [
        "```meter",
        "value: HP",
        "max: MaxHP",
        "```",
        "",
        "> [!note]",
        "> ```plot",
        "> y: third(x)",
        "> to: 3",
        "> ```",
        "",
        "```vars",
        "third(v) = v / 3",
        "```",
    ].join("\n");
    const html = renderMarkdown(body, () => null, { computed: computeBody(NOTES, { id: "S" }, body) });
    expect(html).toContain('<div class="md-meters"><div class="meter__root meter__root--level_ok">');
    expect(html).toMatch(/<div class="callout-body"><figure class="chart__root">.*<title>x 3 · y 1<\/title>/s);
    // Without data, they say so.
    expect(renderMarkdown("```plot\ny: x\nto: 1\n```", () => null)).toContain("This plot is not computed here");
});
