// The computed constructs (```vars, ```meter, ```plot, ```controls): their content computes
// in the note before rendering (app/markdown/compute/outcomes.ts, COMPUTED), and their HTML
// comes from the outcome through the shared code the browser redraws with
// (app/markdown/compute/redraw.ts). A vars block shows only what fails in it (it is code);
// render_note leaves all of them out.
import { mistakeHtml } from "@/app/markdown/compute/html.ts";
import type { BlockOutcome } from "@/app/markdown/compute/outcomes.ts";
import { blockHtml } from "@/app/markdown/compute/redraw.ts";
import type { BlockRenderer } from "./types.ts";

function computed(name: BlockOutcome["kind"], what: string): BlockRenderer {
    return {
        render(block, ctx) {
            const outcome = ctx.computed(name, block.content);
            return outcome ? blockHtml(outcome, ctx.id) : mistakeHtml(`This ${what} is not computed here`, []);
        },
    };
}

export const vars = computed("vars", "vars block");
export const meter = computed("meter", "meter");
export const plot = computed("plot", "plot");
export const controls = computed("controls", "control block");
