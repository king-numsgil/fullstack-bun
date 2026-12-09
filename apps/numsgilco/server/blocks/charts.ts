// ```meter and ```plot: values drawn for people, computed before rendering
// (app/markdown/compute/outcomes.ts) and drawn by the shared code (meter.ts, plot.ts) in the
// design system's `meter` and `chart` recipes. render_note leaves both out.
import { mistakeHtml } from "@/app/markdown/compute/html.ts";
import { metersHtml } from "@/app/markdown/compute/meter.ts";
import { plotHtml } from "@/app/markdown/compute/plot.ts";
import type { BlockRenderer } from "./types.ts";

export const meter: BlockRenderer = {
    render(block, ctx) {
        const computed = ctx.computed("meter", block.content);
        return computed?.kind === "meter"
            ? metersHtml(computed.outcome)
            : mistakeHtml("This meter is not computed here", []);
    },
};

export const plot: BlockRenderer = {
    render(block, ctx) {
        const computed = ctx.computed("plot", block.content);
        return computed?.kind === "plot"
            ? plotHtml(computed.outcome)
            : mistakeHtml("This plot is not computed here", []);
    },
};
