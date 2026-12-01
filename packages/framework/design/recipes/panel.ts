import { defineRecipe } from "@pandacss/dev";

/**
 * A framed block of content (what other systems call a card). `marker: "corner"` draws the
 * HUD's accent tick on the top-left corner; `"top"` a heavy accent rule across the top, for
 * the one record a screen is about (a stat block, an open note); `"none"` neither.
 */
export const panel = defineRecipe({
    className: "panel",
    base: {
        position: "relative",
        display: "grid",
        gap: "3",
        alignContent: "start",
        minWidth: "0",
        padding: "4",
        background: "surface",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
    },
    variants: {
        marker: {
            corner: {
                _before: {
                    content: '""',
                    position: "absolute",
                    top: "-px",
                    left: "-px",
                    width: "3.5",
                    height: "3.5",
                    borderTopWidth: "thick",
                    borderLeftWidth: "thick",
                    borderStyle: "solid",
                    borderColor: "accent",
                    borderRightWidth: "none",
                    borderBottomWidth: "none",
                },
            },
            top: { borderTopWidth: "heavy", borderTopColor: "accent" },
            none: {},
        },
    },
    defaultVariants: { marker: "corner" },
});
