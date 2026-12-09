// ```query        A Dataview-like query (app/markdown/query.ts): its notes as a list, a table or
// list from #x    cards. The queries ran before rendering (app/markdown/compute/outcomes.ts); this shows the
// ```             outcome, or what is wrong with the query (app/markdown/compute/redraw.ts).
import { queryHtml } from "@/app/markdown/compute/redraw.ts";
import type { BlockRenderer } from "./types.ts";

export const query: BlockRenderer = {
    render: (block, ctx) => queryHtml(ctx.query(block.content)),
};
