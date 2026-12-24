// The names of the constructs the server renders (server/blocks/index.ts), for the editor to
// suggest. tests/blocks.test.ts checks this list against the server's registry.

export interface ConstructName {
    name: string;
    /** What it is, shown beside the name in the editor's suggestions. */
    detail: string;
}

export const CONTAINERS: readonly ConstructName[] = [
    { name: "columns", detail: "side by side; holds :::column" },
    { name: "column", detail: "one column, inside ::::columns" },
    { name: "tabs", detail: "one panel at a time; holds :::tab" },
    { name: "tab", detail: "one tab, inside ::::tabs" },
    { name: "infobox", detail: "a box of facts beside the text" },
    { name: "aside", detail: "a margin note" },
];

/** Named fences (```` ```name ````). */
export const FENCES: readonly ConstructName[] = [
    { name: "query", detail: "notes found by a Dataview-like query" },
    { name: "vars", detail: "named values and functions, read like properties" },
    { name: "meter", detail: "a value between a min and a max, as a gauge" },
    { name: "plot", detail: "an expression in x, drawn as a line" },
    { name: "controls", detail: "sliders, knobs and switches that set the note's properties" },
    { name: "svg", detail: "a drawing, from its SVG source; a number after it is its width" },
];
