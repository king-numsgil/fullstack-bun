import { defineSlotRecipe } from "@pandacss/dev";

/**
 * A message box: a short title saying what happened, then what to do about it.
 *
 * ```tsx
 * const a = alert({ tone: "danger" });
 * <div class={a.root} role="alert"><b class={a.title}>Couldn't save</b>You're offline.</div>
 * ```
 */
export const alert = defineSlotRecipe({
    className: "alert",
    slots: ["root", "title"],
    base: {
        root: {
            display: "grid",
            gap: "0.5",
            paddingBlock: "2.5",
            paddingInline: "3",
            fontSize: "md",
            color: "fg",
            borderWidth: "thin",
            borderLeftWidth: "heavy",
            borderStyle: "solid",
        },
        title: { textStyle: "label" },
    },
    variants: {
        tone: {
            danger: {
                root: { borderColor: "danger", background: "danger.soft" },
                title: { color: "danger" },
            },
            warning: {
                root: { borderColor: "gold", background: "gold.soft" },
                title: { color: "gold" },
            },
            ok: {
                root: { borderColor: "accent", background: "accent.soft" },
                title: { color: "accent" },
            },
        },
    },
    defaultVariants: { tone: "danger" },
});
