import { defineRecipe } from "@pandacss/dev";

/**
 * A button with no frame: a chevron that opens a branch, "…" or "All 40" in a line of text.
 * Muted until hovered. It turns off what plain `<button>`s get from `globalCss` (the
 * button look, and its `::before` / `::after`, which would otherwise position themselves
 * against whatever ancestor is positioned, such as a whole sidebar).
 */
export const bareButton = defineRecipe({
    className: "bare-button",
    base: {
        all: "unset",
        position: "relative",
        display: "inline-grid",
        placeItems: "center",
        boxSizing: "border-box",
        color: "muted",
        cursor: "pointer",
        transitionProperty: "color",
        transitionDuration: "fast",
        transitionTimingFunction: "out",
        _before: { content: "none" },
        _after: { content: "none" },
        _hover: { color: "fg" },
        _focusVisible: { outlineWidth: "thick", outlineStyle: "solid", outlineColor: "accent" },
        _disabled: { cursor: "default", opacity: "disabled" },
    },
});
