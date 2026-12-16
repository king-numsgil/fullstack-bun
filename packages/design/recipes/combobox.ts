import { defineSlotRecipe } from "@pandacss/dev";
import { inputBase } from "./field.ts";

/**
 * A searchable select (the `Combobox` component uses it). `trigger` is the closed control,
 * drawn like a `<select>`; `value` and `placeholder` its text. The open list is a `menu` panel
 * (its `root` and `item` slots) holding `search` above `list`; `empty` says nothing matched.
 */
export const combobox = defineSlotRecipe({
    className: "combobox",
    slots: ["trigger", "value", "placeholder", "search", "list", "empty"],
    base: {
        trigger: {
            // A <button>: off with the button look globalCss gives it, then an input's.
            all: "unset",
            boxSizing: "border-box",
            _before: { display: "none" },
            _after: { display: "none" },
            ...inputBase,
            display: "flex",
            alignItems: "center",
            gap: "2",
            minWidth: "0",
            textAlign: "start",
            cursor: "pointer",
            _focusVisible: { outline: "none", borderColor: "accent", boxShadow: "marker" },
        },
        value: { flex: "1", minWidth: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
        placeholder: { flex: "1", minWidth: "0", color: "muted" },
        search: { marginBlockEnd: "1" },
        list: { display: "grid", gap: "0.5", listStyle: "none", margin: "0", padding: "0" },
        empty: { color: "muted", fontSize: "sm", paddingInline: "2.5", paddingBlock: "1.5" },
    },
});
