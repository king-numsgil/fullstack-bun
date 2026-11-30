import { defineRecipe } from "@pandacss/dev";

/**
 * A table of records, put on the `<table>` itself. Wrap it in a box with
 * `overflowX: "auto"` when it can outgrow a phone.
 *
 * - `data-num` on a `<th>`/`<td>`: right-aligned mono digits.
 * - `aria-current="true"` on a `<tr>`: the current one (whose turn it is). It gets an
 *   accent bar and a band of light that loops across the whole row.
 * - `data-hit` on a `<tr>`: shake and flash red once. Remove and re-add it to replay.
 */
export const dataTable = defineRecipe({
    className: "data-table",
    base: {
        width: "full",
        borderCollapse: "collapse",
        fontSize: "md",
        fontVariantNumeric: "tabular-nums",
        "& th": {
            textAlign: "start",
            textStyle: "label",
            color: "muted",
            paddingBlock: "1",
            paddingInline: "2",
            borderBottomWidth: "thin",
            borderBottomStyle: "solid",
            borderBottomColor: "line",
        },
        "& td": {
            paddingBlock: "2",
            paddingInline: "2",
            borderBottomWidth: "thin",
            borderBottomStyle: "solid",
            borderBottomColor: "line",
        },
        "& tbody tr:last-child td": { borderBottomWidth: "none" },
        "& [data-num]": { textAlign: "end", textStyle: "mono" },
        "& tbody tr": {
            transitionProperty: "background-color",
            transitionDuration: "normal",
            transitionTimingFunction: "out",
            _hover: { backgroundColor: "raised" },
        },
        // The band is painted on the row, not per cell, so it runs across the whole row.
        "& tbody tr[aria-current=true]": {
            backgroundColor: "accent.soft",
            backgroundImage: "linear-gradient(90deg, transparent, {colors.accent.soft}, transparent)",
            backgroundSize: "200% 100%",
            animation: "scan",
        },
        "& tbody tr[aria-current=true] > td:first-child": { boxShadow: "marker" },
        "& tbody tr[data-hit]": { animation: "hit" },
    },
});
