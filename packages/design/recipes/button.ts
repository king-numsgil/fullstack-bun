import { defineRecipe, defineStyles } from "@pandacss/dev";

/**
 * What every button looks like, including a plain `<button>` with no class (`globalCss`
 * applies this too): a square-cut corner, a semibold label in normal case, and a tinted
 * band that sweeps in from the left on hover. It works on a link too (`<Link class=...>`):
 * the link's underline is taken off.
 *
 * Surprise: `clip-path` cuts off anything drawn outside the box, so the focus ring is drawn
 * *inside* (a negative outline offset) rather than around it. It cuts the border's corner
 * off too, which only a filled button hides: `_after` draws the diagonal edge in the
 * border's own color and width, and on focus the focus ring's diagonal instead.
 */
const CUT = "8px";
/** How far inside the edge the focus ring starts: its inward offset less its width. */
const RING_INSET = "({spacing.1} - {borderWidths.thick})";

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
    // Controls speak in normal case; tracked uppercase is for headings, labels and tags.
    fontFamily: "body",
    fontSize: "sm",
    fontWeight: "semibold",
    lineHeight: "snug",
    letterSpacing: "normal",
    textTransform: "none",
    textDecoration: "none",
    fontVariationSettings: '"CASL" 0',
    color: "fg",
    background: "raised",
    borderWidth: "thin",
    borderStyle: "solid",
    borderColor: "line",
    borderRadius: "none",
    cursor: "pointer",
    userSelect: "none",
    clipPath: `polygon(0 0, calc(100% - ${CUT}) 0, 100% ${CUT}, 100% 100%, 0 100%)`,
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
    // The cut's edge: a line as long as the diagonal, from where the cut starts on the top
    // edge, turned 45° so its outer side lies on the cut and its width falls inside.
    // Positioned from the padding box, so it is moved out by one border width.
    _after: {
        content: '""',
        position: "absolute",
        top: "calc(-1 * {borderWidths.thin})",
        left: `calc(100% + {borderWidths.thin} - ${CUT})`,
        width: `calc(${CUT} * 1.41421356)`,
        height: "0",
        borderTopWidth: "inherit",
        borderTopStyle: "solid",
        borderTopColor: "inherit",
        transform: "rotate(45deg)",
        transformOrigin: "top left",
        transitionProperty: "border-color",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        pointerEvents: "none",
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
        // The cut takes the ring's corner too: the edge line becomes the ring's diagonal,
        // spanning from where the ring's top side meets the cut to where its right side does.
        _after: {
            top: `calc(${RING_INSET} - {borderWidths.thin})`,
            left: `calc(100% + {borderWidths.thin} - ${CUT} + ${RING_INSET})`,
            width: `calc((${CUT} - 2 * ${RING_INSET}) * 1.41421356)`,
            borderTopWidth: "thick",
            borderTopColor: "accent",
        },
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
 * `ghost` for quiet actions (Cancel, Log out). `size: "icon"` is a square button around an icon.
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
                _focusVisible: { outlineColor: "accent.ink", _after: { borderTopColor: "accent.ink" } },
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
            // Square, for an icon alone (an 18 px icon makes it 30 px): give it an aria-label.
            icon: { padding: "1.5" },
        },
    },
    defaultVariants: { tone: "secondary", size: "md" },
});
