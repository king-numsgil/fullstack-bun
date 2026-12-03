// The layout a note's page and its editor share: the text on the left, a rail of facts on
// the right (sticky on wide screens), sections in the rail split by a line.
import { css } from "@/styled-system/css";

export const railStyles = {
    // The text keeps its reading width on the left; the rail sits at the right edge, and
    // what is left of a wide screen goes between them. Below lg the rail follows the text.
    columns: css({
        display: "grid",
        gap: "8",
        gridTemplateColumns: "minmax(0, 1fr)",
        alignItems: "start",
        lg: { gridTemplateColumns: "minmax(0, 1fr) var(--sizes-rail)", columnGap: "12" },
    }),
    rail: css({
        gap: "0",
        padding: "0",
        lg: { position: "sticky", top: "[calc(var(--spacing-bar) + var(--spacing-6))]" },
        "& > section": { display: "grid", gap: "2", padding: "4" },
        "& > :is(section, img) + section": { borderTopWidth: "thin", borderTopStyle: "solid", borderTopColor: "line" },
        "& h3": { margin: "0", color: "muted" },
        "& ul": { display: "grid", gap: "1" },
        "& a": { textDecoration: "none" },
    }),
    // The rail's whole width, edge to edge; a tall image stops at a square-ish height.
    portrait: css({ display: "block", width: "full", maxHeight: "rail", objectFit: "cover" }),
};
