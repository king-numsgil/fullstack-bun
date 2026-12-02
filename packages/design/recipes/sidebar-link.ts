import { defineRecipe } from "@pandacss/dev";

/**
 * A link in a sidebar: a full-width row that lights up on hover, with the accent marker on
 * its left edge on the current page (`aria-current="page"`, which the router's `Link` sets
 * on its own) or when `active` says a page below it is open.
 */
export const sidebarLink = defineRecipe({
    className: "sidebar-link",
    base: {
        display: "flex",
        alignItems: "center",
        gap: "2",
        minWidth: "0",
        paddingBlock: "1.5",
        paddingInline: "3",
        color: "muted",
        textDecoration: "none",
        overflowWrap: "anywhere",
        transitionProperty: "color, background-color, box-shadow",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        _hover: { color: "fg", background: "raised" },
        "&[aria-current=page]": { color: "fg", background: "accent.soft", boxShadow: "marker" },
    },
    variants: {
        active: {
            true: { color: "fg", boxShadow: "marker" },
            false: {},
        },
    },
    defaultVariants: { active: false },
});
