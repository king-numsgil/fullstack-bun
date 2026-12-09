// How what a note computes shows in it, as HTML: a query's rows by output kind (list, table,
// cards), a `= value`, a ```vars block. A new output kind is an entry in OUTPUTS and in
// OUTPUT_KINDS (app/markdown/query/ast.ts), and its look in `_parts/note-blocks.ts` or a
// recipe. Shared, so the browser draws a recomputed piece exactly as the server did.
import { barList, kanban } from "@/styled-system/recipes";
import type { OutputKind } from "../query.ts";
import type { QueryResult } from "./evaluate.ts";
import { escapeHtml, mistakeHtml } from "./html.ts";
import type { QueryNote } from "./note.ts";
import type { ValueOutcome, VarsOutcome } from "./outcomes.ts";
import { compareText, formatNumber, toNumber } from "./values.ts";

const BARS = barList();
const BOARD = kanban();

/** A `= value` in the text: its value (a dash when it has none), or the code as written, marked, with its mistake. */
export function valueHtml(source: string, outcome: ValueOutcome): string {
    if (!outcome.ok) {
        return `<code class="md-value-error" title="${escapeHtml(outcome.error)}">= ${escapeHtml(source)}</code>`;
    }
    return outcome.text === ""
        ? `<span class="md-value md-value-empty">—</span>`
        : `<span class="md-value">${escapeHtml(outcome.text)}</span>`;
}

/** A ```vars block: each name, its formula and its value (a function shows "function"), then its mistakes. */
export function varsHtml(outcome: VarsOutcome): string {
    const count = outcome.mistakes.length;
    const mistakes =
        count === 0
            ? ""
            : mistakeHtml(`This vars block has ${count === 1 ? "a mistake" : "mistakes"}`, outcome.mistakes);
    if (outcome.rows.length === 0) return mistakes;
    const rows = outcome.rows
        .map((row) => {
            const value =
                row.error !== null
                    ? `<td class="md-vars-error">${escapeHtml(row.error)}</td>`
                    : row.value === null
                      ? `<td class="md-vars-function">function</td>`
                      : `<td>${row.value === "" ? "—" : escapeHtml(row.value)}</td>`;
            return `<tr><th scope="row">${escapeHtml(row.label)}</th><td><code>${escapeHtml(row.formula)}</code></td>${value}</tr>`;
        })
        .join("\n");
    return `<table class="md-vars">\n<thead><tr><th>Name</th><th>Formula</th><th>Value</th></tr></thead>\n<tbody>\n${rows}\n</tbody>\n</table>\n${mistakes}`;
}

export type OutputRenderer = (result: QueryResult) => string;

const link = (note: QueryNote) => `<a href="${escapeHtml(note.href)}">${escapeHtml(note.title)}</a>`;

export const OUTPUTS: Record<OutputKind, OutputRenderer> = {
    // Each note, its values after it.
    list({ rows }) {
        const items = rows.map(({ note, cells }) => {
            const values = cells.filter((value) => value !== "");
            const after =
                values.length === 0 ? "" : ` <span class="md-query-values">${escapeHtml(values.join(" · "))}</span>`;
            return `<li>${link(note)}${after}</li>`;
        });
        return `<ul class="md-query md-query-list">${items.join("")}</ul>\n`;
    },

    // The note first, then a column per field.
    table({ query, rows }) {
        const head = ["Note", ...query.columns.map((c) => c.label)]
            .map((label) => `<th>${escapeHtml(label)}</th>`)
            .join("");
        const body = rows.map(({ note, cells }) => {
            const tds = cells.map((value) => `<td>${escapeHtml(value)}</td>`).join("");
            return `<tr><td>${link(note)}</td>${tds}</tr>`;
        });
        return `<table class="md-query md-query-table"><thead><tr>${head}</thead><tbody>${body.join("")}</tbody></table>\n`;
    },

    // A card per note: its portrait (when it has one), its title, its fields, its tags.
    cards({ query, rows }) {
        const cards = rows.map(({ note, cells }) => {
            const portrait =
                note.portraitUrl === null
                    ? ""
                    : `<img class="md-query-card-portrait" src="${escapeHtml(note.portraitUrl)}" alt="" loading="lazy">`;
            const facts = cells
                .map((value, i) => [query.columns[i]!.label, value] as const)
                .filter(([, value]) => value !== "")
                .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
                .join("");
            const tags =
                note.tags.length === 0
                    ? ""
                    : `<span class="md-query-card-tags">${note.tags.map((t) => escapeHtml(t)).join(" · ")}</span>`;
            return (
                `<a class="md-query-card" href="${escapeHtml(note.href)}">${portrait}` +
                `<span class="md-query-card-body"><span class="md-query-card-title">${escapeHtml(note.title)}</span>` +
                `${facts === "" ? "" : `<dl>${facts}</dl>`}${tags}</span></a>`
            );
        });
        return `<div class="md-query md-query-cards">${cards.join("")}</div>\n`;
    },

    // A bar per note, from one baseline, as long as its value against the largest; the value at
    // its tip (a dash when it is no number). The design system's `barList`.
    bars({ query, rows }) {
        const numbers = rows.map(({ cells }) => toNumber(cells[0] ?? ""));
        const largest = Math.max(0, ...numbers.map((n) => n ?? 0));
        const label = query.columns[0]?.label ?? "";
        const items = rows.map(({ note, cells }, i) => {
            const n = numbers[i];
            const width = n === null || n === undefined || n <= 0 || largest === 0 ? 0 : (n / largest) * 100;
            const shown = n === null || n === undefined ? cells[0] || "—" : formatNumber(n);
            return (
                `<li class="${BARS.row}" title="${escapeHtml(`${note.title}: ${label} ${shown}`)}">` +
                `<a class="${BARS.label}" href="${escapeHtml(note.href)}">${escapeHtml(note.title)}</a>` +
                `<span class="${BARS.track}"><span class="${BARS.fill}" style="width: ${Math.round(width * 10) / 10}%"></span></span>` +
                `<span class="${BARS.value}">${escapeHtml(shown)}</span></li>`
            );
        });
        return `<ul class="md-query ${BARS.root}" aria-label="${escapeHtml(label)}">${items.join("")}</ul>\n`;
    },

    // Notes in columns by their first value (in the language's order, notes without one last),
    // each a card: its title and its other values. The design system's `kanban`.
    kanban({ rows }) {
        const groups = new Map<string, typeof rows>();
        for (const row of rows) {
            const key = row.cells[0] ?? "";
            groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        const keys = [...groups.keys()].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : compareText(a, b)));
        const columns = keys.map((key) => {
            const members = groups.get(key)!;
            const cards = members
                .map(({ note, cells }) => {
                    const values = cells.slice(1).filter((value) => value !== "");
                    const more =
                        values.length === 0
                            ? ""
                            : `<span class="${BOARD.cardValues}">${escapeHtml(values.join(" · "))}</span>`;
                    return `<li><a class="${BOARD.card}" href="${escapeHtml(note.href)}"><span class="${BOARD.cardTitle}">${escapeHtml(note.title)}</span>${more}</a></li>`;
                })
                .join("");
            return (
                `<section class="${BOARD.column}"><header class="${BOARD.header}">` +
                `<span class="md-kanban-name">${escapeHtml(key === "" ? "None" : key)}</span>` +
                `<span class="${BOARD.count}">${members.length}</span></header>` +
                `<ul class="${BOARD.cards}">${cards}</ul></section>`
            );
        });
        return `<div class="md-query ${BOARD.root}">${columns.join("")}</div>\n`;
    },
};
