import { defineRecipe, defineStyles } from "@pandacss/dev";

/**
 * What every button looks like, including a plain `<button>` with no class (`globalCss`
 * applies this too): a square-cut corner, tracked uppercase, and a tinted band that sweeps
 * in from the left on hover.
 *
 * Surprise: `clip-path` cuts off anything drawn outside the box, so the focus ring is drawn
 * *inside* (a negative outline offset) rather than around it.
 */
export const buttonBase = defineStyles({
    position: "relative",
    isolation: "isolate",
    overflow: "hidden",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "2",
    paddingBlock: "2",
    paddingInline: "4",
    textStyle: "label",
    color: "fg",
    background: "raised",
    borderWidth: "thin",
    borderStyle: "solid",
    borderColor: "line",
    borderRadius: "none",
    cursor: "pointer",
    userSelect: "none",
    clipPath: "polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 0 100%)",
    transitionProperty: "background, color, border-color, transform",
    transitionDuration: "normal",
    transitionTimingFunction: "out",
    _before: {
        content: '""',
        position: "absolute",
        inset: "0",
        zIndex: "behind",
        background: "accent.soft",
        transform: "scaleX(0)",
        transformOrigin: "left",
        transitionProperty: "transform",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
    },
    _hover: {
        borderColor: "accent",
        _before: { transform: "scaleX(1)" },
    },
    _active: { transform: "translateY(1px)" },
    _focusVisible: {
        outlineWidth: "thick",
        outlineStyle: "solid",
        outlineColor: "accent",
        outlineOffset: "-1",
    },
    _disabled: {
        opacity: "disabled",
        cursor: "not-allowed",
        _hover: { borderColor: "line" },
        _before: { display: "none" },
    },
});

/**
 * `button({ tone, size })`. `secondary` is what a plain `<button>` already looks like;
 * use `primary` for the one main action on a screen, `danger` for destroying things,
 * `ghost` for quiet actions (Cancel, Log out).
 */
export const button = defineRecipe({
    className: "button",
    base: buttonBase,
    variants: {
        tone: {
            primary: {
                background: "accent",
                color: "accent.ink",
                borderColor: "accent",
                _before: { background: "shine" },
                _focusVisible: { outlineColor: "accent.ink" },
            },
            secondary: {},
            ghost: {
                background: "transparent",
                borderColor: "transparent",
                color: "muted",
                _hover: { color: "fg", borderColor: "transparent" },
            },
            danger: {
                background: "transparent",
                color: "danger",
                borderColor: "danger",
                _before: { background: "danger" },
                _hover: { color: "bg", borderColor: "danger" },
            },
        },
        size: {
            sm: { paddingBlock: "1", paddingInline: "2.5" },
            md: {},
        },
    },
    defaultVariants: { tone: "secondary", size: "md" },
});
