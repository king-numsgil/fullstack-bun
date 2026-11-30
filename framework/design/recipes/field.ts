import { defineSlotRecipe, defineStyles } from "@pandacss/dev";

/**
 * Text inputs, textareas and selects. Applied to the plain elements by `globalCss`, so
 * there is no input recipe. Focus shows as an accent border plus a bar on the left;
 * `aria-invalid="true"` turns both red.
 */
export const inputBase = defineStyles({
    width: "full",
    paddingBlock: "1.5",
    paddingInline: "2.5",
    fontFamily: "inherit",
    fontSize: "md",
    color: "fg",
    background: "bg",
    borderWidth: "thin",
    borderStyle: "solid",
    borderColor: "line",
    borderRadius: "none",
    transitionProperty: "border-color, box-shadow",
    transitionDuration: "normal",
    transitionTimingFunction: "out",
    _placeholder: { color: "muted" },
    _hover: { borderColor: "muted" },
    _focus: { outline: "none", borderColor: "accent", boxShadow: "marker" },
    "&[aria-invalid=true]": { borderColor: "danger", boxShadow: "markerDanger" },
    _disabled: { opacity: "disabled", cursor: "not-allowed" },
});

/**
 * A labelled form field: `field()` returns a class per slot.
 *
 * ```tsx
 * const f = field();
 * <div class={f.root}>
 *     <label class={f.label} for="title">Title</label>
 *     <input id="title" aria-describedby="title-hint" />
 *     <span class={f.hint} id="title-hint">Shown on the list.</span>
 * </div>
 * ```
 *
 * Use `f.error` (with `aria-invalid` on the input) in place of the hint when it is wrong.
 */
export const field = defineSlotRecipe({
    className: "field",
    slots: ["root", "label", "hint", "error"],
    base: {
        root: { display: "grid", gap: "1", minWidth: "0" },
        label: { textStyle: "label", color: "muted" },
        hint: { fontSize: "xs", color: "muted" },
        error: { fontSize: "xs", color: "danger" },
    },
});
