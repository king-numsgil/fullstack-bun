// How a query's rows show in a note, by output kind: list, table, cards. A new kind is an
// entry here and in OUTPUT_KINDS (app/markdown/query/ast.ts), and its look in
// `_parts/note-blocks.ts`.
import type { OutputKind } from "@/app/markdown/query.ts";
import { escapeHtml } from "../blocks/types.ts";
import type { QueryResult } from "./evaluate.ts";
import type { QueryNote } from "./fields.ts";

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
};
