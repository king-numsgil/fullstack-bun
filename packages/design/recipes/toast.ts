import { defineSlotRecipe } from "@pandacss/dev";

/**
 * Short messages in a corner of the window (the `Toaster` component uses it): `root` on the
 * popover that holds them, `item` on each, `message` on its text, `actions` around its
 * buttons. A tone colors the bar on its left, as `alert` does.
 */
export const toast = defineSlotRecipe({
    className: "toast",
    slots: ["root", "item", "message", "actions"],
    base: {
        root: {
            // A popover sits in the top layer, centered and framed by the browser: off with that.
            position: "fixed",
            inset: "auto",
            insetBlockEnd: "4",
            insetInlineStart: "4",
            insetInlineEnd: "4",
            // The browser sizes a popover to fit its content: across the window on a phone.
            width: "[auto]",
            sm: { insetInlineStart: "auto", width: "narrow" },
            margin: "0",
            padding: "0",
            borderWidth: "0",
            background: "transparent",
            color: "fg",
            overflow: "visible",
            listStyle: "none",
            // Only while open: author styles beat the browser's `display: none` for a closed popover.
            "&:popover-open": { display: "grid", gap: "2" },
            // Clicks pass through the empty space between and around the messages.
            pointerEvents: "none",
        },
        item: {
            pointerEvents: "auto",
            display: "flex",
            alignItems: "center",
            gap: "3",
            paddingBlock: "2",
            paddingInlineStart: "3",
            paddingInlineEnd: "1.5",
            fontSize: "md",
            background: "surface",
            borderWidth: "thin",
            borderStyle: "solid",
            borderColor: "line",
            borderInlineStartWidth: "heavy",
            transitionProperty: "opacity, transform",
            transitionDuration: "normal",
            transitionTimingFunction: "out",
            _starting: { opacity: "0", transform: "translateY(0.5rem)" },
        },
        message: { flex: "1", minWidth: "0", overflowWrap: "anywhere" },
        actions: { display: "flex", alignItems: "center", gap: "1", flexShrink: "0" },
    },
    variants: {
        tone: {
            ok: { item: { borderInlineStartColor: "accent" } },
            warning: { item: { borderInlineStartColor: "gold" } },
            danger: { item: { borderInlineStartColor: "danger" } },
        },
    },
    defaultVariants: { tone: "ok" },
});
