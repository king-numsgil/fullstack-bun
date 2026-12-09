import { defineSlotRecipe } from "@pandacss/dev";

/**
 * A line chart, drawn as an SVG inside a frame of HTML labels, so it stretches to its column
 * and its text stays text: `root` holds a `header` (`title`, then the y axis's `axisLabel`),
 * the `frame`, the x axis's `axisLabel` and a `table` view (a `<details>`).
 *
 * In the frame: one `plot` (`<svg viewBox="0 0 1000 1000" preserveAspectRatio="none">`), its
 * `grid` lines and the `line` (hairlines and a 2px line, kept at that width by
 * `vector-effect`), `hit` rects with a `<title>` (the hover tooltip), and HTML ticks placed
 * inline in percent: `yTick` (`top`), `xTick` (`left`) and the `end` value (`top`).
 * Text wears text colors, never the series': only the line is accent.
 */
export const chart = defineSlotRecipe({
    className: "chart",
    slots: [
        "root",
        "header",
        "title",
        "axisLabel",
        "frame",
        "plot",
        "grid",
        "line",
        "hit",
        "yTick",
        "xTick",
        "end",
        "empty",
        "table",
    ],
    base: {
        root: { display: "grid", gap: "2", minWidth: "0", margin: "0" },
        header: { display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: "3", rowGap: "1" },
        title: { fontWeight: "semibold", color: "fg" },
        // In the header beside the title (the y axis), or centered under the frame (the x axis).
        axisLabel: { textStyle: "label", color: "muted", justifySelf: "center" },
        // Room around the plot for the ticks: the y labels on the left, the x labels under it,
        // the end value on the right.
        frame: {
            position: "relative",
            height: "15rem",
            marginInlineStart: "12",
            marginInlineEnd: "12",
            marginBlockStart: "2",
            marginBlockEnd: "6",
        },
        plot: { position: "absolute", inset: "0", width: "full", height: "full", overflow: "visible" },
        grid: { stroke: "line", strokeWidth: "1", vectorEffect: "non-scaling-stroke", fill: "none" },
        line: {
            stroke: "accent",
            strokeWidth: "2",
            strokeLinejoin: "round",
            strokeLinecap: "round",
            vectorEffect: "non-scaling-stroke",
            fill: "none",
        },
        hit: { fill: "transparent", _hover: { fill: "accent.soft" } },
        yTick: {
            position: "absolute",
            right: "100%",
            paddingInlineEnd: "2",
            transform: "translateY(-50%)",
            textStyle: "mono",
            fontSize: "xs",
            color: "muted",
            whiteSpace: "nowrap",
            pointerEvents: "none",
        },
        xTick: {
            position: "absolute",
            top: "100%",
            paddingBlockStart: "1",
            transform: "translateX(-50%)",
            textStyle: "mono",
            fontSize: "xs",
            color: "muted",
            whiteSpace: "nowrap",
            pointerEvents: "none",
        },
        end: {
            position: "absolute",
            left: "100%",
            paddingInlineStart: "2",
            transform: "translateY(-50%)",
            textStyle: "mono",
            fontSize: "sm",
            color: "fg",
            whiteSpace: "nowrap",
            pointerEvents: "none",
        },
        empty: { color: "muted", fontStyle: "italic" },
        table: {
            fontSize: "sm",
            "& summary": { textStyle: "label", color: "muted", cursor: "pointer", width: "fit" },
            "& > div": { maxHeight: "16rem", overflowY: "auto", marginBlockStart: "2" },
        },
    },
});
