// The layout a note's page and its editor share: the text on the left, a rail of facts on
// the right (sticky on wide screens; above the text on narrow ones), sections in the rail split
// by a line.
import { css } from "@/styled-system/css";

export const railStyles = {
    // The text takes the width the rail leaves; the rail sits at the right edge. Below lg
    // the rail comes first, above the text (its `order`).
    columns: css({
        display: "grid",
        gap: "8",
        gridTemplateColumns: "minmax(0, 1fr)",
        alignItems: "start",
        lg: { gridTemplateColumns: "minmax(0, 1fr) var(--sizes-rail)", columnGap: "12" },
    }),
    // Above the text below lg, sticky from lg; where it sticks is `railTop` (under the app's
    // bar) or `railTopInEditor`.
    rail: css({
        gap: "0",
        padding: "0",
        order: "-1",
        lg: { position: "sticky", order: "0" },
        "& > section": { display: "grid", gap: "2", padding: "4" },
        // A section that is one line: its label and its control side by side.
        "& > section[data-inline]": {
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
        },
        "& > :is(section, img) + section": { borderTopWidth: "thin", borderTopStyle: "solid", borderTopColor: "line" },
        "& h3": { margin: "0", color: "muted" },
        "& ul": { display: "grid", gap: "1" },
        "& a": { textDecoration: "none" },
    }),
    railTop: css({ lg: { top: "[calc(var(--spacing-bar) + var(--spacing-6))]" } }),
    /** Under the editor's own sticky bar too (`editorBarHeight` tall). */
    railTopInEditor: css({ lg: { top: "[calc(var(--spacing-bar) + var(--spacing-12) + var(--spacing-6))]" } }),
    /** The editor's sticky bar: Save, Cancel, the view and the Insert menu. */
    editorBar: css({
        position: "sticky",
        top: "bar",
        // Above the editor, whose scroller is a stacking context of its own at 0.
        zIndex: "sticky",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "2",
        minHeight: "12",
        paddingBlock: "2",
        background: "bg",
        borderBlockEndWidth: "thin",
        borderBlockEndStyle: "solid",
        borderBlockEndColor: "line",
    }),
    // The rail's whole width, edge to edge; a tall image stops at a square-ish height.
    portrait: css({ display: "block", width: "full", maxHeight: "rail", objectFit: "cover" }),
};
