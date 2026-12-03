// ::::tabs               One panel shown at a time, chosen by its label. Each `:::tab Label`
// :::tab Overview         is a tab. Radio buttons and CSS, no script: the first tab starts
// ...                     chosen, and each rendering gets its own group name.
// :::
// ::::
import { escapeHtml, type BlockRenderer } from "./types.ts";

export const tabs: BlockRenderer = {
    render(block, ctx) {
        const parts = ctx.blocks(block.content).filter((part) => part.kind === "container" && part.name === "tab");
        if (parts.length === 0) {
            return `<div class="md-tabs">${ctx.render(block.content)}</div>\n`;
        }
        const group = ctx.id("tabs");
        const items = parts.map((part, n) => {
            const id = `${group}-${n}`;
            const label = part.args.trim() === "" ? escapeHtml(`Tab ${n + 1}`) : ctx.inline(part.args);
            const checked = n === 0 ? " checked" : "";
            return (
                `<input type="radio" class="md-tab-input" name="${group}" id="${id}"${checked}>` +
                `<label class="md-tab-label" for="${id}">${label}</label>` +
                `<div class="md-tab-panel">${ctx.render(part.content)}</div>`
            );
        });
        return `<div class="md-tabs">${items.join("")}</div>\n`;
    },
};
