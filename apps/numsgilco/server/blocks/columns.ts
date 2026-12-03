// ::::columns            Side by side on wide screens, stacked on narrow ones. Each
// :::column               `:::column` is a column; anything else inside comes first, above
// ...                     them. Without any `:::column`, the content is one column.
// :::
// ::::
import type { BlockRenderer } from "./types.ts";

export const columns: BlockRenderer = {
    render(block, ctx) {
        const parts = ctx.blocks(block.content).filter((part) => part.kind === "container" && part.name === "column");
        if (parts.length === 0) {
            return `<div class="md-columns"><div class="md-column">${ctx.render(block.content)}</div></div>\n`;
        }
        // What is not in a column, in order, with the columns taken out.
        let rest = "";
        let at = 0;
        for (const part of parts) {
            rest += block.content.slice(at, part.from);
            at = part.to;
        }
        rest += block.content.slice(at);
        const lead = rest.trim() === "" ? "" : ctx.render(rest);
        const cells = parts.map((part) => `<div class="md-column">${ctx.render(part.content)}</div>`).join("");
        return `${lead}<div class="md-columns">${cells}</div>\n`;
    },
};
