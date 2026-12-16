import { defineSlotRecipe } from "@pandacss/dev";

/**
 * A dropdown's list (the `Menu` component uses it): a framed panel of rows, with headings and
 * separators between groups. `root` goes on the popover, `item` on each link or button (`hint`
 * on a quiet part at its end), `heading` on a group's label, `separator` on an `<hr>`. The
 * command palette's results use the same rows. The current item takes
 * `aria-current="page"` and is marked like a sidebar's current link.
 */
export const menu = defineSlotRecipe({
    className: "menu",
    slots: ["root", "item", "hint", "heading", "separator"],
    base: {
        root: {
            // A popover sits in the top layer, centered by the browser: the component places it.
            position: "fixed",
            inset: "auto",
            margin: "0",
            minWidth: "[12rem]",
            maxWidth: "[min(24rem, calc(100vw - 1rem))]",
            maxHeight: "[min(28rem, calc(100dvh - 5rem))]",
            overflowY: "auto",
            padding: "1",
            color: "fg",
            background: "surface",
            borderWidth: "thin",
            borderStyle: "solid",
            borderColor: "line",
            borderTopWidth: "heavy",
            borderTopColor: "accent",
            opacity: "0",
            transform: "translateY(-0.25rem)",
            transitionProperty: "opacity, transform, overlay, display",
            transitionDuration: "fast",
            transitionTimingFunction: "out",
            transitionBehavior: "allow-discrete",
            "&:popover-open": {
                display: "grid",
                gap: "0.5",
                opacity: "1",
                transform: "none",
                _starting: { opacity: "0", transform: "translateY(-0.25rem)" },
            },
        },
        item: {
            // A <button> row too: off with the button look globalCss gives it (frame, cut, sweep).
            all: "unset",
            boxSizing: "border-box",
            width: "full",
            _before: { display: "none" },
            _after: { display: "none" },
            display: "flex",
            alignItems: "center",
            gap: "2",
            paddingBlock: "1.5",
            paddingInline: "2.5",
            color: "fg",
            fontSize: "sm",
            textDecoration: "none",
            overflowWrap: "anywhere",
            borderInlineStartWidth: "thick",
            borderInlineStartStyle: "solid",
            borderInlineStartColor: "transparent",
            cursor: "pointer",
            _hover: { color: "fg", background: "raised" },
            _focusVisible: { outline: "none", background: "accent.soft" },
            // The current page, or a list's chosen option (`aria-current="true"`).
            "&[aria-current=page], &[aria-current=true]": { borderInlineStartColor: "accent", background: "raised" },
            // The option the keyboard is on, in a list that keeps focus in its input (the palette).
            "&[aria-selected=true]": { background: "accent.soft", borderInlineStartColor: "accent" },
        },
        /** A row's quiet second part (a space's name after a note's title). */
        hint: { marginInlineStart: "auto", paddingInlineStart: "3", color: "muted", fontSize: "xs" },
        heading: {
            textStyle: "label",
            fontSize: "xs",
            color: "muted",
            paddingInline: "2.5",
            paddingBlockStart: "2",
            paddingBlockEnd: "0.5",
        },
        separator: {
            margin: "0",
            marginBlock: "1",
            borderWidth: "0",
            borderTopWidth: "thin",
            borderTopStyle: "solid",
            borderTopColor: "line",
        },
    },
});
