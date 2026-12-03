// > [!warning] Title   A callout, as in Obsidian. `[!type]-` is folded, `[!type]+` foldable
// > and open: both are a <details>, so folding needs no script.
import { calloutTitle, calloutTone } from "@/app/markdown/callouts.ts";
import { slug, type BlockRenderer } from "./types.ts";

export const callout: BlockRenderer = {
    render(block, ctx) {
        const title = ctx.inline(block.args.trim() || calloutTitle(block.name));
        const body = block.content.trim() === "" ? "" : `<div class="callout-body">${ctx.render(block.content)}</div>`;
        const attributes = `class="callout" data-callout="${slug(block.name)}" data-tone="${calloutTone(block.name)}"`;
        if (block.fold === "") {
            return `<div ${attributes}><p class="callout-title">${title}</p>${body}</div>\n`;
        }
        const open = block.fold === "+" ? " open" : "";
        return `<details ${attributes}${open}><summary class="callout-title">${title}</summary>${body}</details>\n`;
    },
};
