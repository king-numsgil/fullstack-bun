// ```controls         Inputs bound to the note's own properties, for people to try values:
// property: Speed     moving one recomputes the page in the browser (app/routes/spaces/
// kind: slider        [spaceId]/_parts/live-note.ts), and editors can save what they set.
// min: 0              `property` is needed; `kind` is slider (the default), knob, number,
// max: MaxSpeed       toggle or select. Sliders and knobs need `min` and `max`; `step` is 1
//                     unless set; a select needs `options` (a comma-separated list). `label`
// property: Lit       (the property's name otherwise) and `unit` are text. A blank line
// kind: toggle        starts another control.
// ```
//
// The server renders them disabled, with the stored values; the page's code enables them.
import { controlPanel, knob, slider, toggleSwitch } from "@/styled-system/recipes";
import { checkCalls, fieldKey, propertyNameProblem, QueryError } from "../query.ts";
import { evaluateInNote, type QueryContext } from "./evaluate.ts";
import { escapeHtml, mistakeHtml } from "./html.ts";
import { propertyValue, type Property } from "./note.ts";
import { expressionOf, parseSettings, textOf, type SettingsItem } from "./settings.ts";
import { formatNumber, toNumber, toText, truthy, withUnit } from "./values.ts";

const SPEC = {
    property: { kind: "text", required: true },
    kind: { kind: "text" },
    label: { kind: "text" },
    min: { kind: "expression" },
    max: { kind: "expression" },
    step: { kind: "expression" },
    options: { kind: "text" },
    unit: { kind: "text" },
} as const;

export type ControlKind = "slider" | "knob" | "number" | "toggle" | "select";
export const CONTROL_KINDS: readonly ControlKind[] = ["slider", "knob", "number", "toggle", "select"];

export interface ControlRow {
    /** The property it sets, as written. */
    property: string;
    kind: ControlKind;
    label: string;
    unit: string | null;
    /** The property's value as text; empty when the note has none. */
    text: string;
    /** A slider's, knob's or number's value: the property as a number, else the min (or 0). */
    number: number;
    min: number | null;
    max: number | null;
    step: number;
    /** A select's choices. */
    options: string[];
    /** A toggle's state. */
    on: boolean;
    /** Why it cannot be used: its property is a value of the note, its range is no number. */
    error: string | null;
}

export interface ControlsOutcome {
    controls: ControlRow[];
    mistakes: string[];
}

/** The settings a control was written with, checked: its kind, and what that kind needs. */
function checkItem(item: SettingsItem): string[] {
    const line = `Line ${item.line}`;
    const property = textOf(item, "property");
    // Already said: "a control needs property".
    if (property === null) return [];
    const kind = (textOf(item, "kind") ?? "slider").toLowerCase();
    const mistakes: string[] = [];
    const nameProblem = propertyNameProblem(property);
    if (nameProblem !== null) mistakes.push(`${line}: ${nameProblem}`);
    if (!(CONTROL_KINDS as readonly string[]).includes(kind)) {
        mistakes.push(`${line}: "${kind}" is not a kind of control (${CONTROL_KINDS.join(", ")})`);
    } else if ((kind === "slider" || kind === "knob") && (!item.values.has("min") || !item.values.has("max"))) {
        mistakes.push(`${line}: a ${kind} needs min and max`);
    } else if (kind === "select" && options(item).length === 0) {
        mistakes.push(`${line}: a select needs options, like "options: Calm, Wary, Hostile"`);
    }
    return mistakes;
}

const options = (item: SettingsItem) =>
    (textOf(item, "options") ?? "")
        .split(",")
        .map((option) => option.trim())
        .filter((option) => option !== "");

/** A number from an item's expression; null when unset; a string says why it is not one. */
function numberOf(item: SettingsItem, name: string, context: QueryContext): number | null | string {
    const setting = expressionOf(item, name);
    if (!setting) return null;
    try {
        checkCalls(setting.expression, context.self?.vars ?? null);
    } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        return `${name}: ${error.detail}`;
    }
    const computed = evaluateInNote(setting.expression, context);
    if (!computed.ok) return `${name}: ${computed.error}`;
    return toNumber(computed.value) ?? `${name} is not a number`;
}

function computeControl(item: SettingsItem, context: QueryContext): ControlRow {
    const property = textOf(item, "property")!;
    const kind = (textOf(item, "kind") ?? "slider").toLowerCase() as ControlKind;
    const self = context.self!;
    const value = propertyValue(self, property);
    const text = toText(value);
    const row: ControlRow = {
        property,
        kind,
        label: textOf(item, "label") ?? property,
        unit: textOf(item, "unit"),
        text,
        number: 0,
        min: null,
        max: null,
        step: 1,
        options: options(item),
        on: truthy(value),
        error: null,
    };
    if (self.vars?.has(fieldKey(property))) {
        return { ...row, error: `${property} is a value of this note, not a property: a control cannot set it` };
    }
    const [min, max, step] = ["min", "max", "step"].map((name) => numberOf(item, name, context));
    for (const read of [min, max, step]) if (typeof read === "string") return { ...row, error: read };
    if (typeof min === "number" && typeof max === "number" && min >= max) {
        return { ...row, error: "min must be below max" };
    }
    if (typeof step === "number" && step <= 0) return { ...row, error: "step must be above 0" };
    const low = typeof min === "number" ? min : null;
    return {
        ...row,
        number: toNumber(value) ?? low ?? 0,
        min: low,
        max: typeof max === "number" ? max : null,
        step: typeof step === "number" ? step : 1,
    };
}

/** A ```controls block's controls, read in the context's note, and its mistakes. */
export function evaluateControls(content: string, context: QueryContext): ControlsOutcome {
    const parsed = parseSettings(content, SPEC, "a control");
    const mistakes = [...parsed.mistakes, ...parsed.items.flatMap(checkItem)];
    if (context.self === null) {
        return { controls: [], mistakes: ["Controls set a note's properties: a space's description has none"] };
    }
    if (mistakes.length > 0) return { controls: [], mistakes };
    return { controls: parsed.items.map((item) => computeControl(item, context)), mistakes: [] };
}

/** The properties a ```controls block sets, as written (its mistakes aside). */
export function controlledProperties(content: string): string[] {
    return parseSettings(content, SPEC, "a control").items.flatMap((item) => textOf(item, "property") ?? []);
}

/**
 * `properties` with each of `values` set: in place of the first property of that name
 * (ignoring case; others of the name go), or at the end.
 */
export function mergeProperties(properties: readonly Property[], values: ReadonlyMap<string, string>): Property[] {
    const wanted = new Map([...values].map(([key, value]) => [key.toLowerCase(), { key, value }]));
    const done = new Set<string>();
    const merged: Property[] = [];
    for (const property of properties) {
        const key = property.key.toLowerCase();
        const set = wanted.get(key);
        if (!set) merged.push(property);
        else if (!done.has(key)) {
            merged.push({ key: property.key, value: set.value });
            done.add(key);
        }
    }
    for (const [key, set] of wanted) if (!done.has(key)) merged.push(set);
    return merged;
}

// ---------------------------------------------------------------------------------------
// Showing. The server writes the whole HTML; the browser updates each control in place
// (outputs, ranges, the knob's arcs) so the one being dragged is never replaced.

/** What a control's output says: its number and unit, On or Off, the choice. */
export function controlText(row: Pick<ControlRow, "kind" | "number" | "on" | "text" | "unit">): string {
    if (row.kind === "toggle") return row.on ? "On" : "Off";
    if (row.kind === "select") return row.text || "—";
    return withUnit(formatNumber(row.number), row.unit);
}

/** How far a number is along its range, from 0 to 1. */
export function fractionOf(number: number, min: number | null, max: number | null): number {
    if (min === null || max === null || max <= min) return 0;
    return Math.min(1, Math.max(0, (number - min) / (max - min)));
}

/** A knob's dial, in its 48 × 48 box: 270° from the bottom left, clockwise. */
const CENTER = 24;
const RADIUS = 18;
const point = (fraction: number) => {
    const angle = ((135 + 270 * fraction) * Math.PI) / 180;
    return [CENTER + RADIUS * Math.cos(angle), CENTER + RADIUS * Math.sin(angle)] as const;
};
const arc = (to: number) => {
    if (to <= 0) return "";
    const [x0, y0] = point(0);
    const [x1, y1] = point(to);
    const large = 270 * to > 180 ? 1 : 0;
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${RADIUS} ${RADIUS} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** A knob at `fraction`: its fill arc, and where its indicator ends. */
export function knobGeometry(fraction: number): { fill: string; x: string; y: string } {
    const [x, y] = point(fraction);
    const [ix, iy] = [CENTER + (x - CENTER) * 0.55, CENTER + (y - CENTER) * 0.55];
    return { fill: arc(fraction), x: ix.toFixed(2), y: iy.toFixed(2) };
}

const PANEL = controlPanel();
const KNOB_PANEL = controlPanel({ layout: "knob" });
const SLIDER = slider();
const KNOB = knob();
const SWITCH = toggleSwitch();

/** What keeps browsers and password managers from filling a field (`noAutofill` in @numsgil/design). */
const NO_AUTOFILL = 'autocomplete="off" data-form-type="other" data-1p-ignore data-lpignore="true" data-bwignore';

const percent = (fraction: number) => `${Math.round(fraction * 1000) / 10}%`;

function controlHtml(row: ControlRow, id: string): string {
    const p = row.kind === "knob" ? KNOB_PANEL : PANEL;
    const label = escapeHtml(row.label);
    const output = `<output class="${p.output}" for="${id}">${escapeHtml(controlText(row))}</output>`;
    const header = (tag: "label" | "div") =>
        tag === "label"
            ? `<label class="${p.header}" for="${id}"><span class="${p.label}">${label}</span>${output}</label>`
            : `<div class="${p.header}"><span class="${p.label}" id="${id}-label">${label}</span>${output}</div>`;
    const range = `min="${row.min ?? ""}" max="${row.max ?? ""}" step="${row.step}"`;
    const fraction = fractionOf(row.number, row.min, row.max);
    let input: string;
    switch (row.kind) {
        case "slider":
            input =
                header("label") +
                `<input type="range" id="${id}" class="${SLIDER}" ${range} value="${row.number}" disabled ` +
                `aria-valuetext="${escapeHtml(controlText(row))}" style="--slider-fill: ${percent(fraction)}">`;
            break;
        case "number":
            input =
                header("label") +
                `<input type="number" id="${id}" ${row.min === null ? "" : `min="${row.min}" `}` +
                `${row.max === null ? "" : `max="${row.max}" `}step="${row.step}" value="${row.number}" disabled ${NO_AUTOFILL}>`;
            break;
        case "knob": {
            const dial = knobGeometry(fraction);
            input =
                header("div") +
                `<div class="${KNOB.root}" id="${id}" role="slider" tabindex="0" aria-labelledby="${id}-label" aria-disabled="true" ` +
                `aria-valuemin="${row.min}" aria-valuemax="${row.max}" aria-valuenow="${row.number}" ` +
                `aria-valuetext="${escapeHtml(controlText(row))}" data-min="${row.min}" data-max="${row.max}" ` +
                `data-step="${row.step}" data-value="${row.number}">` +
                `<svg class="${KNOB.dial}" viewBox="0 0 48 48" aria-hidden="true">` +
                `<path class="${KNOB.track}" d="${arc(1)}"/><path class="${KNOB.fill}" d="${dial.fill}"/>` +
                `<line class="${KNOB.indicator}" x1="24" y1="24" x2="${dial.x}" y2="${dial.y}"/></svg></div>`;
            break;
        }
        case "toggle":
            input =
                `<div class="${p.header}"><label class="${p.label}" for="${id}">${label}</label>${output}` +
                `<button type="button" id="${id}" class="${SWITCH}" role="switch" aria-checked="${row.on}" disabled></button></div>`;
            break;
        case "select": {
            const known = row.options.some((option) => option.toLowerCase() === row.text.toLowerCase());
            const choices = [...(known ? [] : [row.text]), ...row.options]
                .map((option) => {
                    const selected = option.toLowerCase() === row.text.toLowerCase() ? " selected" : "";
                    return `<option value="${escapeHtml(option)}"${selected}>${option === "" ? "—" : escapeHtml(option)}</option>`;
                })
                .join("");
            input = header("label") + `<select id="${id}" disabled ${NO_AUTOFILL}>${choices}</select>`;
            break;
        }
    }
    const error = row.error === null ? "" : `<span class="${p.error}">${escapeHtml(row.error)}</span>`;
    return (
        `<div class="${p.control}" data-property="${escapeHtml(row.property)}" data-kind="${row.kind}"` +
        `${row.unit ? ` data-unit="${escapeHtml(row.unit)}"` : ""}>` +
        `${input}${error}</div>`
    );
}

/** A ```controls block: its controls (each id made by `id`), or its mistakes. */
export function controlsHtml(outcome: ControlsOutcome, id: (prefix: string) => string): string {
    if (outcome.mistakes.length > 0) {
        const count = outcome.mistakes.length;
        return mistakeHtml(`This control block has ${count === 1 ? "a mistake" : "mistakes"}`, outcome.mistakes);
    }
    const controls = outcome.controls.map((row) => controlHtml(row, id("control"))).join("");
    return `<div class="md-controls ${PANEL.root}" data-construct="controls">${controls}</div>\n`;
}
