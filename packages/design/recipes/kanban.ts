import { defineSlotRecipe } from "@pandacss/dev";

/**
 * Items as cards in columns, one column per value (a status, a stage): `root` scrolls
 * sideways when the columns outgrow it. Each `column` has a `header` (its value, then the
 * `count`) over its `cards`; a `card` (a link or a box) holds a `cardTitle` and `cardValues`.
 */
export const kanban = defineSlotRecipe({
    className: "kanban",
    slots: ["root", "column", "header", "count", "cards", "card", "cardTitle", "cardValues"],
    base: {
        root: { display: "flex", alignItems: "start", gap: "3", overflowX: "auto", paddingBlockEnd: "2" },
        column: {
            flex: "1 0 12rem",
            maxWidth: "card",
            display: "grid",
            gap: "2",
            padding: "2",
            background: "raised",
        },
        header: {
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: "2",
            paddingInline: "1",
        },
        count: { textStyle: "mono", fontSize: "xs", color: "muted" },
        cards: { display: "grid", gap: "2", margin: "0", padding: "0", listStyle: "none" },
        card: {
            display: "grid",
            gap: "0.5",
            padding: "2",
            color: "fg",
            textDecoration: "none",
            background: "surface",
            borderWidth: "thin",
            borderStyle: "solid",
            borderColor: "line",
            transitionProperty: "border-color",
            transitionDuration: "fast",
            _hover: { borderColor: "accent" },
        },
        cardTitle: { fontWeight: "semibold" },
        cardValues: { fontSize: "sm", color: "muted" },
    },
});
