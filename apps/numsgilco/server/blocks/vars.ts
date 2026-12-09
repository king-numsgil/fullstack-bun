// ```vars              A note's named values and functions (app/markdown/query/vars.ts), one
// Speed = Level * 5   per line. Computed before rendering (server/query/run.ts); shown as a
// ```                 table: each name, its formula, and its value (a function shows none).
import { escapeHtml, type BlockRenderer } from "./types.ts";

export const vars: BlockRenderer = {
    render(block, ctx) {
        const outcome = ctx.vars(block.content);
        if (!outcome) {
            return `<div class="md-query-error"><p class="md-query-error-title">This vars block is not computed here</p></div>\n`;
        }
        const mistakes =
            outcome.mistakes.length === 0
                ? ""
                : `<div class="md-query-error"><p class="md-query-error-title">This vars block has ${outcome.mistakes.length === 1 ? "a mistake" : "mistakes"}</p>${outcome.mistakes
                      .map((mistake) => `<code>${escapeHtml(mistake)}</code>`)
                      .join("<br />")}</div>\n`;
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
    },
};
