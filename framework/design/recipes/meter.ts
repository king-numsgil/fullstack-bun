import { defineSlotRecipe } from "@pandacss/dev";

/**
 * A thin horizontal gauge (hit points, progress, quota). Set the fill's width inline
 * (`style={{ width: "40%" }}`); it animates to new values. `level` colors it: `ok` above
 * half, `mid` above a quarter, `low` below, by convention.
 */
export const meter = defineSlotRecipe({
    className: "meter",
    slots: ["track", "fill"],
    base: {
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
            mid: { fill: { background: "gold" } },
            low: { fill: { background: "danger" } },
        },
    },
    defaultVariants: { level: "ok" },
});
