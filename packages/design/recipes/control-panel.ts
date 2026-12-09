import { defineSlotRecipe } from "@pandacss/dev";

/**
 * Controls that set values (sliders, knobs, switches, selects, number fields), in a grid of
 * `control`s that wraps as the column narrows. Each has a `header`, its `label` on the left
 * and its current value in an `output` on the right, over the input; a switch sits in the
 * header instead (`inline`). A knob's control centers it under the header.
 */
export const controlPanel = defineSlotRecipe({
    className: "control-panel",
    slots: ["root", "control", "header", "label", "output", "error"],
    base: {
        root: {
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(14rem, 1fr))",
            gap: "4",
            padding: "3",
            borderWidth: "thin",
            borderStyle: "solid",
            borderColor: "line",
        },
        control: { display: "grid", gap: "1.5", alignContent: "start", minWidth: "0" },
        header: { display: "flex", alignItems: "center", gap: "2", minWidth: "0", margin: "0" },
        label: {
            flex: "1",
            minWidth: "0",
            textStyle: "label",
            color: "muted",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
        },
        output: { textStyle: "mono", fontSize: "sm", color: "fg", whiteSpace: "nowrap" },
        error: { fontSize: "sm", color: "danger" },
    },
    variants: {
        layout: {
            stacked: {},
            knob: { control: { justifyItems: "center" }, header: { justifySelf: "stretch" } },
        },
    },
    defaultVariants: { layout: "stacked" },
});
