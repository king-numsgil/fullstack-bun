// ```meter          A value between a min and a max, as a gauge, computed in the note.
// label: Load      `value` and `max` are needed; `min` is 0 unless set. Past `warn` the gauge
// value: Weight    turns gold, past `danger` red, with an icon and a word (never color alone);
// max: MaxLoad     with `danger` below `warn`, low values are the bad ones (fuel, margins).
// warn: 0.8 * MaxLoad
// ```              Several meters in one block: a blank line between them.
import { meter } from "@/styled-system/recipes";
import { checkCalls, QueryError } from "../query.ts";
import { evaluateInNote, type QueryContext } from "./evaluate.ts";
import { escapeHtml, mistakeHtml } from "./html.ts";
import { expressionOf, parseSettings, textOf, type SettingsItem } from "./settings.ts";
import { formatNumber, toNumber, withUnit } from "./values.ts";

const SPEC = {
    label: { kind: "text" },
    value: { kind: "expression", required: true },
    min: { kind: "expression" },
    max: { kind: "expression", required: true },
    warn: { kind: "expression" },
    danger: { kind: "expression" },
    unit: { kind: "text" },
} as const;

/** How a meter reads: in range, or past `warn` or `danger`. */
export type MeterLevel = "ok" | "warn" | "danger";

export interface MeterRow {
    label: string;
    /** The value as it shows, with the max: `31 / 38 kg`; a dash for a value that is no number. */
    text: string;
    /** How full, from 0 to 1; null when the value or the range is not a number. */
    fraction: number | null;
    level: MeterLevel;
    /** Why it could not be computed: a mistake in an expression, a cycle, a limit. */
    error: string | null;
    /** For a screen reader: the numbers themselves. */
    value: number | null;
    min: number | null;
    max: number | null;
}

export interface MeterOutcome {
    meters: MeterRow[];
    mistakes: string[];
}

/** A number from an item's expression, or why there is none. */
function numberOf(
    item: SettingsItem,
    name: string,
    context: QueryContext,
): { ok: true; value: number | null } | { ok: false; error: string } {
    const setting = expressionOf(item, name);
    if (!setting) return { ok: true, value: null };
    try {
        checkCalls(setting.expression, context.self?.vars ?? null);
    } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        return { ok: false, error: `${name}: ${error.detail}` };
    }
    const computed = evaluateInNote(setting.expression, context);
    if (!computed.ok) return { ok: false, error: `${name}: ${computed.error}` };
    return { ok: true, value: toNumber(computed.value) };
}

/** Past `warn` or `danger`, going up; or going down, when `danger` is below `warn`. */
function levelOf(value: number, warn: number | null, danger: number | null): MeterLevel {
    const lowIsBad = warn !== null && danger !== null && danger < warn;
    const past = (limit: number | null) => limit !== null && (lowIsBad ? value <= limit : value >= limit);
    return past(danger) ? "danger" : past(warn) ? "warn" : "ok";
}

function computeMeter(item: SettingsItem, context: QueryContext): MeterRow {
    const label = textOf(item, "label") ?? expressionOf(item, "value")?.source ?? "";
    const unit = textOf(item, "unit");
    const empty = { label, text: "—", fraction: null, level: "ok" as const, value: null, min: null, max: null };
    const read = ["value", "min", "max", "warn", "danger"].map((name) => numberOf(item, name, context));
    const failed = read.find((result) => !result.ok);
    if (failed && !failed.ok) return { ...empty, error: failed.error };
    const [value, min, max, warn, danger] = read.map((result) => (result.ok ? result.value : null));
    const low = min ?? 0;
    const shown = value === null || value === undefined ? "—" : formatNumber(value);
    const top = max === null || max === undefined ? "" : ` / ${formatNumber(max)}`;
    const text = withUnit(`${shown}${top}`, unit);
    if (value === null || value === undefined || max === null || max === undefined || max === low) {
        return { ...empty, text, error: null, value: value ?? null, min: low, max: max ?? null };
    }
    const fraction = Math.min(1, Math.max(0, (value - low) / (max - low)));
    return {
        label,
        text,
        fraction,
        level: levelOf(value, warn ?? null, danger ?? null),
        error: null,
        value,
        min: low,
        max,
    };
}

/** A ```meter block's meters, computed in the context's note, and its mistakes. */
export function evaluateMeters(content: string, context: QueryContext): MeterOutcome {
    const parsed = parseSettings(content, SPEC, "a meter");
    const valid = parsed.mistakes.length === 0 ? parsed.items : [];
    return { meters: valid.map((item) => computeMeter(item, context)), mistakes: parsed.mistakes };
}

// ---------------------------------------------------------------------------------------
// HTML. Each level's classes are written out whole, so Panda finds them (it reads calls, not values).

const LEVELS = { ok: meter({ level: "ok" }), warn: meter({ level: "mid" }), danger: meter({ level: "low" }) };

/** Lucide's triangle-alert and octagon-alert (ISC), for the status beside a level's word. */
const ICONS = {
    warn: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    danger: '<path d="M12 16h.01"/><path d="M12 8v4"/><path d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z"/>',
} as const;

function status(level: MeterLevel, classes: string): string {
    if (level === "ok") return "";
    const word = level === "warn" ? "Warning" : "Danger";
    const icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[level]}</svg>`;
    return `<span class="${classes}">${icon}${word}</span>`;
}

function meterHtml(row: MeterRow): string {
    const classes = LEVELS[row.level];
    const value = row.error === null ? escapeHtml(row.text) : "—";
    const header =
        `<span class="${classes.header}"><span class="${classes.label}">${escapeHtml(row.label)}</span>` +
        `<span class="${classes.value}">${value}</span>${status(row.level, classes.status)}</span>`;
    const numbers =
        row.value === null || row.min === null || row.max === null
            ? ""
            : ` aria-valuenow="${row.value}" aria-valuemin="${row.min}" aria-valuemax="${row.max}"`;
    const width = row.fraction === null ? 0 : Math.round(row.fraction * 1000) / 10;
    const track =
        `<span class="${classes.track}" role="meter" aria-label="${escapeHtml(row.label)}"${numbers} aria-valuetext="${escapeHtml(row.text)}">` +
        `<span class="${classes.fill}" style="width: ${width}%"></span></span>`;
    const error = row.error === null ? "" : `<span class="md-meter-error">${escapeHtml(row.error)}</span>`;
    return `<div class="${classes.root}">${header}${track}${error}</div>`;
}

/** A ```meter block: its meters, one under the other, then its mistakes. */
export function metersHtml(outcome: MeterOutcome): string {
    const meters = outcome.meters.map(meterHtml).join("");
    const count = outcome.mistakes.length;
    const mistakes =
        count === 0 ? "" : mistakeHtml(`This meter has ${count === 1 ? "a mistake" : "mistakes"}`, outcome.mistakes);
    return `${meters === "" ? "" : `<div class="md-meters">${meters}</div>\n`}${mistakes}`;
}
