// Computed parts of a page as HTML, from their outcomes: what the server's block renderers
// write, and what the browser writes again when a control changes a value
// (app/routes/spaces/[spaceId]/_parts/live-note.ts).
//
// On a page with controls, the server marks each computed part (`markComputed`) with its kind
// and its source, so the browser can find and recompute it without the note's Markdown.
import type { QueryContext } from "./evaluate.ts";
import { controlsHtml } from "./controls.ts";
import { escapeHtml, mistakeHtml } from "./html.ts";
import { metersHtml } from "./meter.ts";
import { computeBlock, evaluateQuery, evaluateValue, type BlockOutcome, type QueryOutcome } from "./outcomes.ts";
import { OUTPUTS, valueHtml, varsHtml } from "./outputs.ts";
import { plotHtml } from "./plot.ts";

/** A ```query block: its notes, none, or what is wrong with it. */
export function queryHtml(outcome: QueryOutcome | undefined): string {
    if (!outcome || !outcome.ok) {
        return mistakeHtml("This query has a mistake", [outcome ? outcome.error : "Queries do not run here."]);
    }
    if (outcome.result.rows.length === 0) return `<p class="md-query-empty">No notes match this query.</p>\n`;
    return OUTPUTS[outcome.result.query.output](outcome.result);
}

/**
 * A computed construct's HTML; `id` makes ids for the controls' inputs. A ```vars block is code:
 * its values show where something asks for them (a `= value`, a query), so it shows only what fails.
 */
export function blockHtml(outcome: BlockOutcome, id: (prefix: string) => string): string {
    switch (outcome.kind) {
        case "vars":
            return varsHtml(outcome.outcome);
        case "meter":
            return metersHtml(outcome.outcome);
        case "plot":
            return plotHtml(outcome.outcome);
        case "controls":
            return controlsHtml(outcome.outcome, id);
    }
}

/** What a computed part is: a query, a `= value`, or a computed construct's fence name. */
export type ComputedKind = "query" | "value" | BlockOutcome["kind"];

/** `html`, marked as the computed part `kind` with `source` (a block's content, a value's expression). */
export function markComputed(kind: ComputedKind, source: string, html: string): string {
    const tag = kind === "value" ? "span" : "div";
    return `<${tag} class="md-computed" data-computed="${kind}" data-source="${escapeHtml(source)}">${html}</${tag}>`;
}

/** A computed part's HTML, computed again in `context`; null for a kind that is not one. */
export function recomputedHtml(
    kind: string,
    source: string,
    context: QueryContext,
    id: (prefix: string) => string,
): string | null {
    if (kind === "query") return queryHtml(evaluateQuery(source, context));
    if (kind === "value") return valueHtml(source, evaluateValue(source, context));
    const outcome = computeBlock(kind, source, context);
    return outcome ? blockHtml(outcome, id) : null;
}
