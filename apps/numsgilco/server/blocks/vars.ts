// ```vars              A note's named values and functions (app/markdown/query/vars.ts), one
// Speed = Level * 5   per line. Computed before rendering (app/markdown/compute/outcomes.ts);
// ```                 shown as a table (varsHtml): each name, its formula, and its value.
import { mistakeHtml } from "@/app/markdown/compute/html.ts";
import { varsHtml } from "@/app/markdown/compute/outputs.ts";
import type { BlockRenderer } from "./types.ts";

export const vars: BlockRenderer = {
    render(block, ctx) {
        const computed = ctx.computed("vars", block.content);
        return computed?.kind === "vars"
            ? varsHtml(computed.outcome)
            : mistakeHtml("This vars block is not computed here", []);
    },
};
