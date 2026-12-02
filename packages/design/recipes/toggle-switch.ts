import { defineRecipe } from "@pandacss/dev";

/**
 * An on/off switch, for a `<button role="switch" aria-checked="true|false">`: the state is
 * read from `aria-checked`, so flipping that attribute is all the code needs to do. Named
 * `toggleSwitch` because `switch` is a reserved word.
 *
 * It undoes the plain-button look (`globalCss` styles every `<button>`): no cut corner (nor
 * its edge line), no sweep.
 */
export const toggleSwitch = defineRecipe({
    className: "toggle-switch",
    base: {
        position: "relative",
        flexShrink: "0",
        width: "10",
        height: "5.5",
        padding: "0",
        background: "raised",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        clipPath: "none",
        overflow: "visible",
        cursor: "pointer",
        transitionProperty: "background, border-color",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        _before: { display: "none" },
        _after: {
            content: '""',
            position: "absolute",
            top: "0.75",
            left: "0.75",
            width: "3.5",
            height: "3.5",
            background: "muted",
            // Undoes the cut corner's edge line, which plain buttons draw in `_after` too.
            borderTopWidth: "0",
            transform: "none",
            transformOrigin: "center",
            transitionProperty: "transform, background",
            transitionDuration: "normal",
            transitionTimingFunction: "out",
        },
        _hover: { borderColor: "accent" },
        _focusVisible: { outlineOffset: "0.5" },
        "&[aria-checked=true]": {
            background: "accent",
            borderColor: "accent",
            _after: { transform: "translateX(18px)", background: "accent.ink" },
        },
    },
});
