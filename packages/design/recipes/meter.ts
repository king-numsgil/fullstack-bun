import { defineSlotRecipe } from "@pandacss/dev";

/**
 * A thin horizontal gauge (hit points, progress, quota). Set the fill's width inline
 * (`style={{ width: "40%" }}`); it animates to new values. `level` colors it: `ok` above
 * half, `mid` above a quarter, `low` below, by convention.
 *
 * Alone, `track` and `fill` sit in a row of their own. With a label, `root` stacks a
 * `header` (the `label` on the left, the `value` on the right, then a `status`: an icon and a
 * word, so a level never reads by color alone) over the track.
 */
export const meter = defineSlotRecipe({
    className: "meter",
    slots: ["root", "header", "label", "value", "status", "track", "fill"],
    base: {
        root: { display: "grid", gap: "1.5", minWidth: "0" },
        header: { display: "flex", alignItems: "baseline", gap: "2", minWidth: "0" },
        label: {
            flex: "1",
            minWidth: "0",
            textStyle: "label",
            color: "muted",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
        },
        value: { textStyle: "mono", fontSize: "sm", color: "fg", whiteSpace: "nowrap" },
        status: {
            display: "inline-flex",
            alignItems: "center",
            gap: "1",
            textStyle: "label",
            "& svg": { width: "3.5", height: "3.5", flexShrink: "0" },
        },
        track: { flex: "1", height: "1.5", minWidth: "16", background: "raised", overflow: "hidden" },
        fill: {
            display: "block",
            height: "full",
            transitionProperty: "width, background",
            transitionDuration: "slow",
            transitionTimingFunction: "out",
        },
    },
    variants: {
        level: {
            ok: { fill: { background: "accent" } },
            mid: { fill: { background: "gold" }, status: { color: "gold" } },
            low: { fill: { background: "danger" }, status: { color: "danger" } },
        },
    },
    defaultVariants: { level: "ok" },
});
