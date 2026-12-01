import { defineSlotRecipe } from "@pandacss/dev";

/**
 * A modal `<dialog>`. The platform does the behavior, so most dialogs need no script:
 *
 * - a `<button commandfor="id" command="show-modal">` opens it, in the top layer (above
 *   everything, whatever `overflow` or `z-index` its parents have), with focus trapped
 *   inside and the rest of the page inert;
 * - Escape, or a click on the backdrop with `closedby="any"`, closes it;
 * - buttons inside a `<form method="dialog">` close it and set `dialog.returnValue` to their
 *   `value` (read it in `onClose`).
 *
 * ```tsx
 * const d = dialog();
 * <dialog id="depose" class={d.root} closedby="any" onClose={(e) => use(e.currentTarget.returnValue)}>
 *     <form method="dialog" class={d.content}>
 *         <h2 class={d.title}>Depose the king?</h2>
 *         <p>He will not take it well.</p>
 *         <div class={d.actions}>
 *             <button value="">Cancel</button>
 *             <button value="depose" class={button({ tone: "danger" })}>Depose</button>
 *         </div>
 *     </form>
 * </dialog>
 * ```
 *
 * It rises in and sinks out (`@starting-style` and `allow-discrete` transitions).
 */
export const dialog = defineSlotRecipe({
    className: "dialog",
    slots: ["root", "content", "title", "actions"],
    base: {
        root: {
            width: "narrow",
            margin: "auto",
            padding: "0",
            color: "fg",
            background: "surface",
            borderWidth: "thin",
            borderStyle: "solid",
            borderColor: "line",
            borderTopWidth: "heavy",
            borderTopColor: "accent",
            opacity: "0",
            transform: "translateY(0.75rem)",
            transitionProperty: "opacity, transform, overlay, display",
            transitionDuration: "normal",
            transitionTimingFunction: "out",
            transitionBehavior: "allow-discrete",
            _backdrop: {
                background: "scrim",
                opacity: "0",
                transitionProperty: "opacity, overlay, display",
                transitionDuration: "normal",
                transitionTimingFunction: "out",
                transitionBehavior: "allow-discrete",
            },
            "&[open]": {
                opacity: "1",
                transform: "translateY(0)",
                _starting: { opacity: "0", transform: "translateY(0.75rem)" },
                _backdrop: {
                    opacity: "1",
                    _starting: { opacity: "0" },
                },
            },
        },
        content: { display: "grid", gap: "3", padding: "5", "& p": { margin: "0" } },
        title: { margin: "0" },
        actions: { display: "flex", justifyContent: "flex-end", gap: "2", marginTop: "2" },
    },
});
