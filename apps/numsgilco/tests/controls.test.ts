// ```controls (app/markdown/compute/controls.ts): their settings, what they read in the note,
// their HTML, and what a page's Save may write (controlledBy, mergeProperties). The page that
// makes them live is tested in the browser (tests/controls-browser.test.ts).
import { expect, test } from "bun:test";
import {
    controlsHtml,
    evaluateControls,
    fractionOf,
    knobGeometry,
    mergeProperties,
} from "../app/markdown/compute/controls.ts";
import type { QueryContext } from "../app/markdown/compute/evaluate.ts";
import type { QueryNote } from "../app/markdown/compute/note.ts";
import { controlledBy, evaluateQuery } from "../app/markdown/compute/outcomes.ts";
import { recomputedHtml } from "../app/markdown/compute/redraw.ts";
import { truthy } from "../app/markdown/compute/values.ts";
import { noteVars } from "../app/markdown/query.ts";

function note(id: string, properties: [string, string][], vars: string[] = []): QueryNote {
    const definitions = noteVars(["```vars", ...vars, "```"].join("\n")).definitions;
    return {
        id,
        title: id,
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

const SELF = note(
    "Dials",
    [
        ["Speed", "30"],
        ["Lit", "false"],
        ["Pace", "steady"],
        ["Top", "50"],
    ],
    ["Double = Speed * 2"],
);
const context: QueryContext = { notes: [SELF], self: SELF };
/** Ids counted from 1 again for each test that needs them. */
const ids = () => {
    let n = 0;
    return (prefix: string) => `${prefix}-${++n}`;
};
const id = ids();

test("controls read the note's properties; their range can be computed", () => {
    const content = [
        "property: Speed",
        "min: 0",
        "max: Top * 2",
        "step: 5",
        "unit: km/h",
        "",
        "property: Lit",
        "kind: toggle",
        "label: Lantern",
        "",
        "property: Pace",
        "kind: SELECT",
        "options: slow, steady , forced",
        "",
        "property: Missing",
        "kind: number",
    ].join("\n");
    const { controls, mistakes } = evaluateControls(content, context);
    expect(mistakes).toEqual([]);
    expect(controls.map((c) => [c.property, c.kind, c.label, c.number, c.min, c.max, c.step, c.on, c.text])).toEqual([
        ["Speed", "slider", "Speed", 30, 0, 100, 5, true, "30"],
        // "false" is false (truthy reads it so).
        ["Lit", "toggle", "Lantern", 0, null, null, 1, false, "false"],
        ["Pace", "select", "Pace", 0, null, null, 1, true, "steady"],
        // A property the note lacks: empty, and 0 for a number.
        ["Missing", "number", "Missing", 0, null, null, 1, false, ""],
    ]);
    expect(controls[2]!.options).toEqual(["slow", "steady", "forced"]);
});

test("mistakes: settings, kinds, what each kind needs; a value or a bad range is the control's error", () => {
    const mistakes = (content: string) => evaluateControls(content, context).mistakes;
    expect(mistakes("kind: slider")).toEqual(["Line 1: a control needs property"]);
    expect(mistakes("property: Speed\nkind: dial")).toEqual([
        'Line 1: "dial" is not a kind of control (slider, knob, number, toggle, select)',
    ]);
    expect(mistakes("property: Speed\nmin: 0")).toEqual(["Line 1: a slider needs min and max"]);
    expect(mistakes("property: Speed\nkind: knob\nmax: 3")).toEqual(["Line 1: a knob needs min and max"]);
    expect(mistakes("property: Pace\nkind: select")).toEqual([
        'Line 1: a select needs options, like "options: Calm, Wary, Hostile"',
    ]);
    expect(mistakes("property: hit points\nkind: number")).toEqual([
        'Line 1: "hit points" cannot be a property\'s name: use letters and digits, starting with a letter (like hitPoints)',
    ]);
    expect(evaluateControls("property: Speed\nkind: number", { notes: [], self: null }).mistakes).toEqual([
        "Controls set a note's properties: a space's description has none",
    ]);

    const error = (content: string) => evaluateControls(content, context).controls[0]?.error;
    expect(error("property: Double\nkind: number")).toBe(
        "Double is a value of this note, not a property: a control cannot set it",
    );
    expect(error("property: Speed\nmin: 10\nmax: 5")).toBe("min must be below max");
    expect(error("property: Speed\nmin: 0\nmax: Pace")).toBe("max is not a number");
    expect(error("property: Speed\nmin: 0\nmax: nope(1)")).toBe('max: No function "nope"');
    expect(error("property: Speed\nkind: number\nstep: 0")).toBe("step must be above 0");
});

test("the HTML: the design system's controls, disabled until the page enables them", () => {
    const html = controlsHtml(
        evaluateControls(
            [
                "property: Speed",
                "min: 0",
                "max: 100",
                "unit: km/h",
                "",
                "property: Speed",
                "kind: knob",
                "min: 0",
                "max: 60",
                "",
                "property: Lit",
                "kind: toggle",
                "",
                "property: Pace",
                "kind: select",
                "options: slow, forced",
                "",
                "property: Top",
                "kind: number",
            ].join("\n"),
            context,
        ),
        ids(),
    );
    expect(html).toMatch(/^<div class="md-controls control-panel__root[^"]*" data-construct="controls">/);
    expect(html).toContain('data-property="Speed" data-kind="slider" data-unit="km/h"');
    expect(html).toContain(
        '<input type="range" id="control-1" class="slider" min="0" max="100" step="1" value="30" disabled aria-valuetext="30 km/h" style="--slider-fill: 30%">',
    );
    expect(html).toMatch(/<output class="control-panel__output[^"]*" for="control-1">30 km\/h<\/output>/);
    // A knob: a slider to assistive tech, its arc drawn to half (30 of 60).
    expect(html).toContain('role="slider" tabindex="0" aria-labelledby="control-2-label" aria-disabled="true"');
    expect(html).toContain(`<path class="knob__fill" d="${knobGeometry(0.5).fill}"/>`);
    expect(html).toContain('role="switch" aria-checked="false" disabled');
    // A value that is not one of the options is kept as the first choice.
    expect(html).toContain(
        '<option value="steady" selected>steady</option><option value="slow">slow</option><option value="forced">forced</option>',
    );
    expect(html).toContain('<input type="number" id="control-5" step="1" value="50" disabled autocomplete="off"');
    expect(controlsHtml(evaluateControls("kind: knob", context), id)).toContain("This control block has a mistake");
});

test("knob geometry: 270° from the bottom left; fractions stay within the range", () => {
    expect(knobGeometry(0).fill).toBe("");
    expect(knobGeometry(1).fill).toMatch(/^M11\.27 36\.73A18 18 0 1 1 36\.73 36\.73$/);
    // Halfway points straight up.
    expect(knobGeometry(0.5)).toMatchObject({ x: "24.00", y: "14.10" });
    expect([fractionOf(5, 0, 10), fractionOf(-1, 0, 10), fractionOf(20, 0, 10), fractionOf(3, null, 10)]).toEqual([
        0.5, 0, 1, 0,
    ]);
});

test("what Save may write: the properties a body's controls set, merged into the note's", () => {
    const body = [
        "```controls",
        "property: Speed",
        "kind: number",
        "```",
        "",
        "> [!note]",
        "> ```controls",
        "> property: lit",
        "> kind: toggle",
        "> ```",
    ].join("\n");
    expect([...controlledBy(body)]).toEqual(["speed", "lit"]);
    const properties = [
        { key: "Speed", value: "1" },
        { key: "Tag", value: "a" },
        { key: "speed", value: "2" },
    ];
    expect(
        mergeProperties(
            properties,
            new Map([
                ["SPEED", "9"],
                ["Lit", "true"],
            ]),
        ),
    ).toEqual([
        { key: "Speed", value: "9" },
        { key: "Tag", value: "a" },
        { key: "Lit", value: "true" },
    ]);
});

test('"false" is false in conditions, as a toggle writes it', () => {
    expect([truthy("false"), truthy(" FALSE "), truthy("true"), truthy("0"), truthy("")]).toEqual([
        false,
        false,
        true,
        true,
        false,
    ]);
    const outcome = evaluateQuery("list where not Lit", {
        notes: [SELF, note("Other", [["Lit", "true"]])],
        self: null,
    });
    expect(outcome.ok && outcome.result.rows.map((row) => row.note.id)).toEqual(["Dials"]);
});

test("the browser recomputes a marked part with the same code as the server", () => {
    const changed = note("Dials", [["Speed", "45"]], ["Double = Speed * 2"]);
    const in_ = { notes: [changed], self: changed };
    expect(recomputedHtml("value", "Double", in_, id)).toBe('<span class="md-value">90</span>');
    expect(recomputedHtml("meter", "value: Speed\nmax: 90", in_, id)).toContain('style="width: 50%"');
    expect(recomputedHtml("nothing", "x", in_, id)).toBeNull();
});
