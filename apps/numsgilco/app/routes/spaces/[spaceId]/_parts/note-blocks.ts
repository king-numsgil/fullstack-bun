// How the Markdown constructs, attachments and colored code look in a rendered note
// (server/blocks/, server/attachments.ts and server/highlight.ts write their HTML).
// Applied with `noteBody` by NoteBody; a new construct adds its rules here.
//
// Layouts switch on the note's own width, not the screen's (a container query): the same
// note is wide on its page and narrow in the editor's Split pane.
import { css } from "@/styled-system/css";

/** Wide enough for columns side by side and boxes floated beside the text. */
const WIDE = "@container (min-width: 36rem)";

export const noteBlocks = css({
    // Floated boxes (infobox, aside) stay inside the note.
    display: "flow-root",
    containerType: "inline-size",
    "& :is(.callout-body, .md-column, .md-tab-panel, .md-infobox, .md-aside, .md-block) > :first-child": {
        marginBlockStart: "0",
    },
    "& :is(.callout-body, .md-column, .md-tab-panel, .md-infobox, .md-aside, .md-block) > :last-child": {
        marginBlockEnd: "0",
    },

    // > [!type] Title: a bar in the type's tone, a tinted ground where the tone has one.
    // flow-root: beside a floated box, not underneath it.
    "& .callout": {
        display: "flow-root",
        marginBlock: "4",
        paddingBlock: "3",
        paddingInline: "4",
        background: "raised",
        borderInlineStartWidth: "thick",
        borderInlineStartStyle: "solid",
        borderInlineStartColor: "sky",
    },
    "& .callout-title": { margin: "0", fontWeight: "bold", color: "sky" },
    "& summary.callout-title": { cursor: "pointer" },
    "& .callout-body": { marginBlockStart: "2" },
    "& .callout[data-tone=accent]": { borderInlineStartColor: "accent", background: "accent.soft" },
    "& .callout[data-tone=accent] > .callout-title": { color: "accent" },
    "& .callout[data-tone=gold]": { borderInlineStartColor: "gold", background: "gold.soft" },
    "& .callout[data-tone=gold] > .callout-title": { color: "gold" },
    "& .callout[data-tone=danger]": { borderInlineStartColor: "danger", background: "danger.soft" },
    "& .callout[data-tone=danger] > .callout-title": { color: "danger" },
    "& .callout[data-tone=rose]": { borderInlineStartColor: "rose" },
    "& .callout[data-tone=rose] > .callout-title": { color: "rose" },
    "& .callout[data-tone=muted]": { borderInlineStartColor: "line" },
    "& .callout[data-tone=muted] > .callout-title": { color: "muted" },

    // ::::columns: side by side when the note is wide, stacked otherwise.
    "& .md-columns": {
        display: "grid",
        gap: "6",
        marginBlock: "4",
        [WIDE]: { gridAutoFlow: "column", gridAutoColumns: "[minmax(0, 1fr)]" },
    },

    // ::::tabs: labels in a row, the checked one's panel below them (radios, no script).
    "& .md-tabs": { display: "flex", flexWrap: "wrap", marginBlock: "4" },
    "& .md-tab-input": { srOnly: true },
    "& .md-tab-label": {
        paddingInline: "3",
        paddingBlock: "1.5",
        cursor: "pointer",
        color: "muted",
        textStyle: "label",
        borderBlockEndWidth: "thick",
        borderBlockEndStyle: "solid",
        borderBlockEndColor: "transparent",
        _hover: { color: "fg" },
    },
    "& .md-tab-input:checked + .md-tab-label": { color: "fg", borderBlockEndColor: "accent" },
    "& .md-tab-input:focus-visible + .md-tab-label": {
        outlineStyle: "solid",
        outlineWidth: "[2px]",
        outlineColor: "accent",
    },
    "& .md-tab-panel": {
        display: "none",
        order: "1",
        width: "full",
        paddingBlockStart: "3",
        borderBlockStartWidth: "thin",
        borderBlockStartStyle: "solid",
        borderBlockStartColor: "line",
    },
    "& .md-tab-input:checked + .md-tab-label + .md-tab-panel": { display: "block" },

    // :::infobox Title: a wiki-style box of facts, beside the text when the note is wide.
    "& .md-infobox": {
        marginBlock: "4",
        padding: "4",
        fontSize: "md",
        background: "raised",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        [WIDE]: {
            float: "right",
            clear: "right",
            width: "rail",
            maxWidth: "[50%]",
            marginInlineStart: "6",
            marginBlockStart: "0",
        },
    },
    "& .md-infobox-title": {
        textStyle: "title",
        fontSize: "xl",
        textAlign: "center",
        margin: "0",
        marginBlockEnd: "3",
    },
    "& .md-infobox img": { display: "block", width: "full" },

    // :::aside Title: a quieter margin note.
    "& .md-aside": {
        marginBlock: "4",
        paddingInlineStart: "4",
        fontSize: "md",
        color: "muted",
        borderInlineStartWidth: "thin",
        borderInlineStartStyle: "solid",
        borderInlineStartColor: "line",
        [WIDE]: {
            float: "right",
            clear: "right",
            width: "[min(40%, 16rem)]",
            marginInlineStart: "6",
            marginBlockStart: "0",
        },
    },
    "& .md-aside-title": { textStyle: "label", margin: "0", marginBlockEnd: "1" },

    // ```query: a list, a table (the plain table look), or cards with the portrait on top.
    "& .md-query-values": { color: "muted", fontSize: "md" },
    "& .md-query-cards": {
        display: "grid",
        gap: "4",
        marginBlock: "4",
        gridTemplateColumns: "[repeat(auto-fill, minmax(min(100%, 12rem), 1fr))]",
    },
    "& .md-query-card": {
        display: "flex",
        flexDirection: "column",
        color: "fg",
        textDecoration: "none",
        background: "raised",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        _hover: { borderColor: "accent" },
    },
    // Scaled down: a strip of the portrait, not the whole picture.
    "& .md-query-card-portrait": { display: "block", width: "full", height: "[8rem]", objectFit: "cover" },
    "& .md-query-card-body": { display: "grid", gap: "1.5", padding: "3" },
    "& .md-query-card-title": { textStyle: "title", fontSize: "lg" },
    // A label takes at most half the card and wraps past that, so its value always has room.
    "& .md-query-card dl": {
        display: "grid",
        gridTemplateColumns: "[fit-content(50%) minmax(0, 1fr)]",
        alignItems: "baseline",
        columnGap: "3",
        rowGap: "1",
        margin: "0",
        fontSize: "sm",
        "& dt": { textStyle: "label", color: "muted" },
        "& dd": { margin: "0", overflowWrap: "anywhere" },
    },
    "& .md-query-card-tags": { color: "sky", fontSize: "sm" },
    "& .md-query-empty": { color: "muted", fontStyle: "italic" },
    "& .md-query-error": {
        marginBlock: "4",
        padding: "3",
        background: "danger.soft",
        borderInlineStartWidth: "thick",
        borderInlineStartStyle: "solid",
        borderInlineStartColor: "danger",
        "& code": { whiteSpace: "pre-wrap" },
    },
    "& .md-query-error-title": { margin: "0", marginBlockEnd: "1", fontWeight: "bold", color: "danger" },

    // Query outputs drawn by the design system (bars: `barList`, kanban: `kanban`), spaced like
    // the other blocks; the kanban stays within the note and scrolls sideways.
    "& ul.md-query, & div.md-query:not(.md-query-cards)": { marginBlock: "4" },
    // The note's own lists have bullets and room for them (note-body.tsx); these lists are drawn.
    "& :is(.bar-list__root, .kanban__cards)": { paddingInlineStart: "0", listStyleType: "none" },
    "& :is(.bar-list__root, .kanban__cards) > li + li": { marginBlockStart: "0" },
    "& .md-kanban-name": { textStyle: "label", color: "fg" },

    // On a page with controls, each computed part is wrapped for the browser to find again
    // (app/markdown/compute/redraw.ts): the wrapper takes no room of its own.
    "& .md-computed": { display: "contents" },
    // ```controls: the design system's `controlPanel`.
    "& .md-controls": { marginBlock: "4" },

    // ```meter: gauges one under the other (the design system's `meter`); ```plot: a `chart`.
    "& .md-meters": { display: "grid", gap: "3", marginBlock: "4" },
    "& .md-meter-error": { fontSize: "sm", color: "danger" },
    "& figure": { marginBlock: "4" },

    // ```vars: the plain table look; a function's and a failure's value set apart.
    "& .md-vars th[scope=row]": { fontWeight: "normal", whiteSpace: "nowrap" },
    "& .md-vars-function": { color: "muted", fontStyle: "italic" },
    "& .md-vars-error": { color: "danger" },
    // `= value` in the text: a value reads as text; one that has none, or a mistake, is marked.
    "& .md-value-empty": { color: "muted" },
    "& .md-value-error": { color: "danger", textDecoration: "underline wavy", cursor: "help" },

    // Any other :::name: a plain box, its title as a label.
    "& .md-block": {
        display: "flow-root",
        marginBlock: "4",
        padding: "4",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
    },
    "& .md-block-title": { textStyle: "label", color: "muted", margin: "0", marginBlockEnd: "2" },

    // An attachment alone on its line (server/attachments.ts): a text file's code under its
    // name, or the name alone, as a card.
    "& .md-file": {
        marginBlock: "4",
        marginInline: "0",
        borderWidth: "thin",
        borderStyle: "solid",
    },
    "& .md-file > figcaption": { paddingBlock: "2", paddingInline: "3", fontSize: "sm" },
    "& .md-file > pre": {
        margin: "0",
        maxHeight: "[32rem]",
        overflowY: "auto",
        borderWidth: "[0]",
        borderBlockStartWidth: "thin",
    },
    "& .attachment-size": { color: "muted", fontSize: "sm" },

    // A rules entry alone on its line (![[spell:Fireball]], server/rules/links.ts): its name
    // and kind, its facts as a grid of label and value, its text, its source.
    "& .rules-embed": {
        display: "flow-root",
        marginBlock: "4",
        padding: "4",
        background: "raised",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        borderInlineStartWidth: "thick",
        borderInlineStartColor: "accent",
    },
    "& .rules-embed > header": { display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: "3" },
    "& .rules-embed-name": { textStyle: "title", fontSize: "lg", letterSpacing: "normal", textTransform: "none" },
    "& .rules-embed-meta": { fontSize: "sm", color: "muted" },
    "& .rules-embed-facts": {
        display: "grid",
        gridTemplateColumns: "auto minmax(0, 1fr)",
        columnGap: "3",
        rowGap: "1",
        marginBlock: "3",
        fontSize: "sm",
    },
    "& .rules-embed-facts > dt": { textStyle: "label", fontSize: "xs", color: "muted" },
    "& .rules-embed-facts > dd": { margin: "0" },
    "& .rules-embed-text > :first-child": { marginBlockStart: "0" },
    "& .rules-embed-label": { textStyle: "label", fontSize: "xs", color: "muted", marginBlockEnd: "1" },
    "& .rules-embed-source": { fontSize: "xs", color: "muted", marginBlockEnd: "0" },
    // Code's colors: code-theme.ts.
});
