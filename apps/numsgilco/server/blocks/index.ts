// The Markdown constructs, by name. Adding one: the app's CLAUDE.md, "Adding to the notes".
// The syntax is already there (app/markdown/blocks.ts).
import type { Block } from "@/app/markdown/blocks.ts";
import { aside, infobox, plainBox } from "./boxes.ts";
import { callout } from "./callout.ts";
import { columns } from "./columns.ts";
import { controls, meter, plot, vars } from "./computed.ts";
import { query } from "./query.ts";
import { svg } from "./svg.ts";
import { tabs } from "./tabs.ts";
import type { BlockRenderer } from "./types.ts";

/** `:::name` containers. `column` and `tab` are parts of `columns` and `tabs`; alone they are plain boxes. */
const CONTAINERS: Record<string, BlockRenderer> = { columns, tabs, infobox, aside };

/** Named fences (```` ```name ````): raw content for constructs that are not Markdown. */
const FENCES: Record<string, BlockRenderer> = { query, vars, meter, plot, controls, svg };

/** The container names with a construct of their own (app/markdown/constructs.ts lists them for the editor). */
export const CONTAINER_NAMES: readonly string[] = Object.keys(CONTAINERS);

/** The fence names that are constructs; every other fence stays code. */
export const FENCE_NAMES: ReadonlySet<string> = new Set(Object.keys(FENCES));

export function rendererFor(block: Block): BlockRenderer {
    switch (block.kind) {
        case "callout":
            return callout;
        case "fence":
            return FENCES[block.name] ?? plainBox;
        case "container":
            return CONTAINERS[block.name] ?? plainBox;
    }
}
