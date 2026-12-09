import { defineSlotRecipe } from "@pandacss/dev";

/**
 * Ranked horizontal bars: one row per item, its label, a bar from a shared baseline, and its
 * value at the tip. Put `root` on a `<ul>` and `row` on each `<li>` (rows line up through a
 * subgrid); set each fill's width inline (`style="width: 40%"`), relative to the largest.
 *
 * One series, one color (accent). Bars are thin (12px) and square, like the system; the
 * value is text, never the bar's color. A row without a value has an empty track.
 */
export const barList = defineSlotRecipe({
    className: "bar-list",
    slots: ["root", "row", "label", "track", "fill", "value"],
    base: {
        root: {
            display: "grid",
            gridTemplateColumns: "fit-content(40%) minmax(4rem, 1fr) auto",
            columnGap: "3",
            rowGap: "1.5",
            alignItems: "center",
            margin: "0",
            padding: "0",
            listStyle: "none",
        },
        row: {
            display: "grid",
            gridColumn: "1 / -1",
            gridTemplateColumns: "subgrid",
            alignItems: "center",
            margin: "0",
            paddingBlock: "0.5",
            _hover: { background: "raised" },
        },
        label: { minWidth: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
        // The baseline: a hairline the bars grow from.
        track: {
            display: "block",
            height: "3",
            borderInlineStartWidth: "thin",
            borderInlineStartStyle: "solid",
            borderInlineStartColor: "line",
        },
        fill: {
            display: "block",
            height: "full",
            background: "accent",
            transitionProperty: "width",
            transitionDuration: "slow",
            transitionTimingFunction: "out",
        },
        value: { textStyle: "mono", fontSize: "sm", color: "fg", textAlign: "end", whiteSpace: "nowrap" },
    },
});
