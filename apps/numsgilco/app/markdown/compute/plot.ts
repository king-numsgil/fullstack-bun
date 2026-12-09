// ```plot                          An expression in x, sampled from `from` to `to` and drawn as
// title: Drag on a sphere          a line, computed in the note: `y` and `to` are needed, `from`
// y: [[Physics]].drag(x, 0.47)     is 0 unless set. `samples` (60) says how many points (2 to
// to: 50                           500); `min` and `max` widen the y axis; `xLabel` and `yLabel`
// xLabel: Speed (m/s)              name the axes. Where y has no value, the line has a gap.
// ```
//
// Drawn as the design system's `chart`: a stretched SVG for the grid and the line, HTML for
// every text, a hover title per sample, and a table of the samples.
import { chart, dataTable } from "@/styled-system/recipes";
import { checkCalls, QueryError } from "../query.ts";
import { evaluateInNote, evaluateWith, type QueryContext } from "./evaluate.ts";
import { escapeHtml, mistakeHtml } from "./html.ts";
import { countOf, expressionOf, parseSettings, textOf, type SettingsItem } from "./settings.ts";
import { formatNumber, toNumber } from "./values.ts";

const SPEC = {
    title: { kind: "text" },
    y: { kind: "expression", required: true },
    from: { kind: "expression" },
    to: { kind: "expression", required: true },
    samples: { kind: "count" },
    min: { kind: "expression" },
    max: { kind: "expression" },
    xLabel: { kind: "text" },
    yLabel: { kind: "text" },
} as const;

export const DEFAULT_SAMPLES = 60;
export const MAX_SAMPLES = 500;

export interface PlotOutcome {
    title: string | null;
    xLabel: string | null;
    yLabel: string | null;
    /** The samples, in order; `y` is null where it has no value (a gap in the line). */
    points: { x: number; y: number | null }[];
    /** Where the y axis must reach, beyond the samples. */
    min: number | null;
    max: number | null;
    /** Why it could not be drawn: a mistake in an expression, a range that is no number, a cycle. */
    error: string | null;
    mistakes: string[];
}

/** A number from a setting computed in the note, or why there is none. */
function settingNumber(item: SettingsItem, name: string, context: QueryContext): number | null | string {
    const setting = expressionOf(item, name);
    if (!setting) return null;
    const computed = evaluateInNote(setting.expression, context);
    if (!computed.ok) return `${name}: ${computed.error}`;
    const value = toNumber(computed.value);
    return value === null ? `${name} is not a number` : value;
}

function computePlot(item: SettingsItem, context: QueryContext): PlotOutcome {
    const outcome: PlotOutcome = {
        title: textOf(item, "title"),
        xLabel: textOf(item, "xLabel"),
        yLabel: textOf(item, "yLabel"),
        points: [],
        min: null,
        max: null,
        error: null,
        mistakes: [],
    };
    const y = expressionOf(item, "y")!;
    try {
        for (const name of ["y", "from", "to", "min", "max"]) {
            const setting = expressionOf(item, name);
            if (setting) checkCalls(setting.expression, context.self?.vars ?? null);
        }
    } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        return { ...outcome, error: error.detail };
    }
    const [from, to, min, max] = ["from", "to", "min", "max"].map((name) => settingNumber(item, name, context));
    for (const read of [from, to, min, max]) if (typeof read === "string") return { ...outcome, error: read };
    const start = typeof from === "number" ? from : 0;
    const end = to as number;
    if (start === end) return { ...outcome, error: "from and to are the same: there is nothing to draw" };
    const samples = Math.min(MAX_SAMPLES, Math.max(2, countOf(item, "samples") ?? DEFAULT_SAMPLES));
    for (let i = 0; i < samples; i++) {
        const x = start + ((end - start) * i) / (samples - 1);
        const computed = evaluateWith(y.expression, context, new Map([["x", x]]));
        if (!computed.ok) return { ...outcome, error: `y at x = ${formatNumber(x)}: ${computed.error}` };
        outcome.points.push({ x, y: toNumber(computed.value) });
    }
    return { ...outcome, min: typeof min === "number" ? min : null, max: typeof max === "number" ? max : null };
}

/** A ```plot block, sampled in the context's note, or its mistakes. */
export function evaluatePlot(content: string, context: QueryContext): PlotOutcome {
    const parsed = parseSettings(content, SPEC, "a plot", true);
    const item = parsed.items[0];
    if (parsed.mistakes.length > 0 || !item) {
        const mistakes = item ? parsed.mistakes : [...parsed.mistakes, "Line 1: a plot needs y and to"];
        return {
            title: null,
            xLabel: null,
            yLabel: null,
            points: [],
            min: null,
            max: null,
            error: null,
            mistakes,
        };
    }
    return computePlot(item, context);
}

// ---------------------------------------------------------------------------------------
// Drawing.

/** A step that reads well (1, 2 or 5 times a power of ten) for about `count` ticks across `span`. */
function niceStep(span: number, count: number): number {
    const rough = span / count;
    const power = 10 ** Math.floor(Math.log10(rough));
    const scaled = rough / power;
    return (scaled < 1.5 ? 1 : scaled < 3.5 ? 2 : scaled < 7.5 ? 5 : 10) * power;
}

/** The ticks of an axis over [low, high]: round numbers, and how many decimals they need. */
export function ticks(
    low: number,
    high: number,
    count = 5,
    step = niceStep(high - low, count),
): { values: number[]; decimals: number } {
    const decimals = Math.max(0, -Math.floor(Math.log10(step)));
    const values: number[] = [];
    for (let value = Math.ceil(low / step - 1e-9) * step; value <= high + step * 1e-9; value += step) {
        values.push(Number(value.toFixed(decimals)));
    }
    return { values, decimals };
}

/** A sample's value as text: six significant digits are plenty to read off a line. */
const short = (value: number) => formatNumber(Number(value.toPrecision(6)));

/** A tick as text: its decimals, without a minus on zero. */
const tickText = (value: number, decimals: number) => (Object.is(value, -0) ? 0 : value).toFixed(decimals);

/**
 * The y axis: the samples' range and min/max, widened to its ticks' step (which it returns,
 * so the ticks reach both ends); a flat line gets room around it.
 */
function yDomain(outcome: PlotOutcome, ys: number[]): [number, number, number] {
    let low = Math.min(...ys, ...(outcome.min === null ? [] : [outcome.min]));
    let high = Math.max(...ys, ...(outcome.max === null ? [] : [outcome.max]));
    if (low === high) {
        const pad = Math.abs(low) * 0.1 || 1;
        low -= pad;
        high += pad;
    }
    const step = niceStep(high - low, 4);
    return [Math.floor(low / step) * step, Math.ceil(high / step) * step, step];
}

const PLOT = chart();
const TABLE = dataTable();

/** A ```plot block as HTML: the chart, or why there is none. */
export function plotHtml(outcome: PlotOutcome): string {
    if (outcome.mistakes.length > 0) {
        const count = outcome.mistakes.length;
        return mistakeHtml(`This plot has ${count === 1 ? "a mistake" : "mistakes"}`, outcome.mistakes);
    }
    const header =
        outcome.title === null && outcome.yLabel === null
            ? ""
            : `<div class="${PLOT.header}">${outcome.title === null ? "" : `<span class="${PLOT.title}">${escapeHtml(outcome.title)}</span>`}` +
              `${outcome.yLabel === null ? "" : `<span class="${PLOT.axisLabel}">${escapeHtml(outcome.yLabel)}</span>`}</div>`;
    // Float noise against the line's span (sin(π) is 1.2e-16, not 0) is 0.
    const raw = outcome.points.flatMap((point) => (point.y === null ? [] : [point.y]));
    const noise = (Math.max(...raw) - Math.min(...raw)) * 1e-9;
    const points = outcome.points.map(({ x, y }) => ({ x, y: y !== null && Math.abs(y) < noise ? 0 : y }));
    const ys = points.flatMap((point) => (point.y === null ? [] : [point.y]));
    if (outcome.error !== null || ys.length === 0) {
        const why = outcome.error ?? "y has no value anywhere from `from` to `to`";
        return `<figure class="${PLOT.root}">${header}<p class="${PLOT.empty}">Nothing to draw: ${escapeHtml(why)}</p></figure>\n`;
    }

    const x0 = points[0]!.x;
    const x1 = points.at(-1)!.x;
    const [y0, y1, yStep] = yDomain(outcome, ys);
    const px = (x: number) => ((x - x0) / (x1 - x0)) * 1000;
    const py = (y: number) => 1000 - ((y - y0) / (y1 - y0)) * 1000;
    const pct = (n: number) => Math.round(n * 10) / 100;

    // The line, broken where y has no value.
    let path = "";
    let drawing = false;
    for (const { x, y } of points) {
        if (y === null) {
            drawing = false;
            continue;
        }
        path += `${drawing ? "L" : "M"}${px(x).toFixed(1)} ${py(y).toFixed(1)}`;
        drawing = true;
    }

    const yTicks = ticks(y0, y1, 4, yStep);
    const xTicks = ticks(Math.min(x0, x1), Math.max(x0, x1));
    const grid = yTicks.values
        .map(
            (value) =>
                `<line class="${PLOT.grid}" x1="0" x2="1000" y1="${py(value).toFixed(1)}" y2="${py(value).toFixed(1)}"/>`,
        )
        .join("");
    const yLabels = yTicks.values
        .map(
            (value) =>
                `<span class="${PLOT.yTick}" style="top: ${pct(py(value))}%">${tickText(value, yTicks.decimals)}</span>`,
        )
        .join("");
    const xLabels = xTicks.values
        .map(
            (value) =>
                `<span class="${PLOT.xTick}" style="left: ${pct(px(value))}%">${tickText(value, xTicks.decimals)}</span>`,
        )
        .join("");

    // A hover title per sample: a strip from halfway to the previous sample to halfway to the next.
    const xName = outcome.xLabel ?? "x";
    const yName = outcome.yLabel ?? "y";
    const hits = points
        .map(({ x, y }, i) => {
            const left = i === 0 ? 0 : (px(points[i - 1]!.x) + px(x)) / 2;
            const right = i === points.length - 1 ? 1000 : (px(x) + px(points[i + 1]!.x)) / 2;
            const title = `${xName} ${short(x)} · ${yName} ${y === null ? "—" : short(y)}`;
            return `<rect class="${PLOT.hit}" x="${Math.min(left, right).toFixed(1)}" y="0" width="${Math.abs(right - left).toFixed(1)}" height="1000"><title>${escapeHtml(title)}</title></rect>`;
        })
        .join("");

    // The value at the end of the line: the one label the line gets.
    const last = points.findLast((point) => point.y !== null)!;
    const end = `<span class="${PLOT.end}" style="top: ${pct(py(last.y!))}%">${short(last.y!)}</span>`;

    const label = `${outcome.title ?? yName}, from ${xName} ${short(x0)} to ${short(x1)}`;
    const svg =
        `<svg class="${PLOT.plot}" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">` +
        `${grid}<path class="${PLOT.line}" d="${path}"/>${hits}</svg>`;
    const frame = `<div class="${PLOT.frame}" role="img" aria-label="${escapeHtml(label)}">${svg}${yLabels}${xLabels}${end}</div>`;
    const axis = outcome.xLabel === null ? "" : `<span class="${PLOT.axisLabel}">${escapeHtml(outcome.xLabel)}</span>`;
    const rows = points
        .map(({ x, y }) => `<tr><td data-num>${short(x)}</td><td data-num>${y === null ? "—" : short(y)}</td></tr>`)
        .join("");
    const table =
        `<details class="${PLOT.table}"><summary>Values</summary><div><table class="${TABLE}">` +
        `<thead><tr><th data-num>${escapeHtml(xName)}</th><th data-num>${escapeHtml(yName)}</th></tr></thead>` +
        `<tbody>${rows}</tbody></table></div></details>`;
    return `<figure class="${PLOT.root}">${header}${frame}${axis}${table}</figure>\n`;
}
