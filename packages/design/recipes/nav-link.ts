import { defineRecipe } from "@pandacss/dev";

/**
 * A link in a navigation bar: a semibold label with an accent underline that slides in
 * from the left, half on hover and fully on the current page (`aria-current="page"`, which
 * the router's `Link` sets on its own).
 */
export const navLink = defineRecipe({
    className: "nav-link",
    base: {
        position: "relative",
        display: "inline-block",
        paddingBlock: "1.5",
        paddingInline: "2.5",
        fontSize: "sm",
        fontWeight: "semibold",
        lineHeight: "snug",
        color: "muted",
        textDecoration: "none",
        transitionProperty: "color",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        _after: {
            content: '""',
            position: "absolute",
            left: "2.5",
            right: "2.5",
            bottom: "0",
            height: "0.5",
            background: "accent",
            transform: "scaleX(0)",
            transformOrigin: "left",
            transitionProperty: "transform",
            transitionDuration: "normal",
            transitionTimingFunction: "out",
        },
        _hover: { color: "fg", _after: { transform: "scaleX(0.5)" } },
        "&[aria-current=page]": { color: "fg", _after: { transform: "scaleX(1)" } },
    },
});
