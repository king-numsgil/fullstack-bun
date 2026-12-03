// How a query's notes show, by output kind: list, table, cards. A new kind is an entry here
// and in OUTPUT_KINDS (app/markdown/query.ts), and its look in `_parts/note-blocks.ts`.
import type { Column, OutputKind } from "@/app/markdown/query.ts";
import { escapeHtml } from "../blocks/types.ts";
import type { Ulid } from "../ulid.ts";
import { displayValue, type QueryNote } from "./evaluate.ts";

export type OutputRenderer = (notes: QueryNote[], columns: Column[], byId: ReadonlyMap<Ulid, QueryNote>) => string;

const link = (note: QueryNote) => `<a href="${escapeHtml(note.href)}">${escapeHtml(note.title)}</a>`;

export const OUTPUTS: Record<OutputKind, OutputRenderer> = {
    // Each note, its fields after it.
    list(notes, columns, byId) {
        const items = notes.map((note) => {
            const values = columns.map((c) => displayValue(note, c.field, byId)).filter((v) => v !== "");
            const after =
                values.length === 0 ? "" : ` <span class="md-query-values">${escapeHtml(values.join(" · "))}</span>`;
            return `<li>${link(note)}${after}</li>`;
        });
        return `<ul class="md-query md-query-list">${items.join("")}</ul>\n`;
    },

    // The note first, then a column per field.
    table(notes, columns, byId) {
        const head = ["Note", ...columns.map((c) => c.label)].map((label) => `<th>${escapeHtml(label)}</th>`).join("");
        const rows = notes.map((note) => {
            const cells = columns.map((c) => `<td>${escapeHtml(displayValue(note, c.field, byId))}</td>`).join("");
            return `<tr><td>${link(note)}</td>${cells}</tr>`;
        });
        return `<table class="md-query md-query-table"><thead><tr>${head}</thead><tbody>${rows.join("")}</tbody></table>\n`;
    },

    // A card per note: its portrait (when it has one), its title, its fields, its tags.
    cards(notes, columns, byId) {
        const cards = notes.map((note) => {
            const portrait =
                note.portraitUrl === null
                    ? ""
                    : `<img class="md-query-card-portrait" src="${escapeHtml(note.portraitUrl)}" alt="" loading="lazy">`;
            const facts = columns
                .map((c) => [c.label, displayValue(note, c.field, byId)] as const)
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
