// ```query        A Dataview-like query (app/markdown/query.ts): its notes as a list, a table or
// list from #x    cards. The queries ran before rendering (app/markdown/compute/outcomes.ts); this shows the
// ```             outcome, or what is wrong with the query.
import { OUTPUTS } from "@/app/markdown/compute/outputs.ts";
import { escapeHtml, type BlockRenderer } from "./types.ts";

export const query: BlockRenderer = {
    render(block, ctx) {
        const outcome = ctx.query(block.content);
        if (!outcome || !outcome.ok) {
            const message = outcome ? outcome.error : "Queries do not run here.";
            return `<div class="md-query-error"><p class="md-query-error-title">This query has a mistake</p><code>${escapeHtml(message)}</code></div>\n`;
        }
        if (outcome.result.rows.length === 0) {
            return `<p class="md-query-empty">No notes match this query.</p>\n`;
        }
        return OUTPUTS[outcome.result.query.output](outcome.result);
    },
};
