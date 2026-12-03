// Boxes with an optional title. `:::infobox Title` is a wiki-style box of facts, beside the
// text on wide screens; `:::aside Title` a quieter margin note. Any other container name,
// unknown or not built yet, is a plain box with its name as a class, so nothing breaks.
import { slug, type BlockRenderer } from "./types.ts";

function box(className: string, titleClass: string): BlockRenderer {
    return {
        render(block, ctx) {
            const title = block.args.trim() === "" ? "" : `<p class="${titleClass}">${ctx.inline(block.args)}</p>`;
            return `<aside class="${className}">${title}${ctx.render(block.content)}</aside>\n`;
        },
    };
}

export const infobox = box("md-infobox", "md-infobox-title");
export const aside = box("md-aside", "md-aside-title");

export const plainBox: BlockRenderer = {
    render(block, ctx) {
        const title = block.args.trim() === "" ? "" : `<p class="md-block-title">${ctx.inline(block.args)}</p>`;
        return `<div class="md-block md-block-${slug(block.name)}">${title}${ctx.render(block.content)}</div>\n`;
    },
};
