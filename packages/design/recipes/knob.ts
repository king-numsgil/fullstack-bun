import { defineSlotRecipe } from "@pandacss/dev";

/**
 * A rotary control: a `root` with `role="slider"` and `tabindex="0"` holding an SVG (`dial`,
 * viewBox 0 0 48 48) of a `track` arc (270°, open at the bottom), a `fill` arc in accent up to
 * the value, and an `indicator` line from the center. The code draws the arcs; dragging up or
 * down, the arrow keys, Page Up/Down, Home and End move it.
 */
export const knob = defineSlotRecipe({
    className: "knob",
    slots: ["root", "dial", "track", "fill", "indicator"],
    base: {
        root: {
            display: "inline-grid",
            placeItems: "center",
            width: "16",
            height: "16",
            cursor: "ns-resize",
            touchAction: "none",
            userSelect: "none",
            _focusVisible: { outlineOffset: "0.5" },
            "&[aria-disabled=true]": { cursor: "default", opacity: "0.6" },
        },
        dial: { width: "full", height: "full", overflow: "visible" },
        track: { fill: "none", stroke: "line", strokeWidth: "4" },
        fill: { fill: "none", stroke: "accent", strokeWidth: "4" },
        indicator: { stroke: "fg", strokeWidth: "2", strokeLinecap: "square" },
    },
});
