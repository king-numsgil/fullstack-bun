// How the editor looks: the design system's CSS variables, so light and dark follow the
// page's theme with no second palette. Prose in the reading font, like the note itself;
// code and math source in the mono.
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const color = (name: string) => `var(--colors-${name})`;

export const editorTheme = EditorView.theme({
    "&": {
        color: color("fg"),
        backgroundColor: color("surface"),
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: color("line"),
        fontFamily: "var(--fonts-body)",
        fontSize: "var(--font-sizes-lg)",
        fontVariationSettings: '"CASL" 0',
    },
    "&.cm-focused": { outline: "none", boxShadow: "var(--shadows-marker)" },
    ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.7", minHeight: "24rem" },
    ".cm-content": { padding: "1rem 1.25rem", caretColor: color("accent") },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: color("accent"), borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
        { backgroundColor: color("accent-soft") },
    ".cm-activeLine": { backgroundColor: "transparent" },
    ".cm-placeholder": { color: color("muted") },
    // Autocomplete and search, in the panel's colors.
    ".cm-tooltip": { backgroundColor: color("raised"), color: color("fg"), border: `1px solid ${color("line")}` },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: color("accent-soft"), color: color("fg") },
    ".cm-completionDetail": { color: color("muted"), fontStyle: "normal", marginLeft: "0.75em" },
    ".cm-panels": { backgroundColor: color("raised"), color: color("fg") },
    ".cm-searchMatch": { backgroundColor: color("gold-soft"), outline: `1px solid ${color("gold")}` },
    ".cm-searchMatch-selected": { backgroundColor: color("accent-soft") },
    // Live preview pieces (live-preview.ts).
    ".cm-math": { cursor: "text" },
    ".cm-math-display": { display: "block", textAlign: "center", padding: "0.25em 0" },
    ".cm-math-error": { color: color("danger") },
    ".cm-image": { display: "block", maxWidth: "100%", maxHeight: "20rem", margin: "0.25em 0" },
    ".cm-uploading": { color: color("muted"), fontStyle: "italic" },
    ".cm-wikilink": {
        color: color("accent"),
        backgroundColor: color("accent-soft"),
        padding: "0 0.25em",
        cursor: "text",
    },
    ".cm-wikilink-missing": { color: color("gold"), backgroundColor: color("gold-soft") },
    ".cm-link-text": { color: color("accent"), textDecoration: "underline" },
    // Blocks (blocks.ts): the `:::` lines muted, a callout's first line in its tone.
    ".cm-block-mark": { fontFamily: "var(--fonts-mono)", fontSize: "0.85em", color: color("muted") },
    // All in the tone: Markdown reads `[!type]` as a link, which would color it apart.
    ".cm-callout-head": { fontWeight: "700" },
    ".cm-callout-head *": { color: "inherit" },
    ".cm-callout-sky": { color: color("sky") },
    ".cm-callout-accent": { color: color("accent") },
    ".cm-callout-gold": { color: color("gold") },
    ".cm-callout-danger": { color: color("danger") },
    ".cm-callout-rose": { color: color("rose") },
    ".cm-callout-muted": { color: color("muted") },
});

/** Markdown's look in the source: headings sized like the note, marks and code muted. */
const markdownHighlight = HighlightStyle.define([
    { tag: tags.heading1, fontSize: "1.9em", fontFamily: "var(--fonts-serif)", fontWeight: "700" },
    { tag: tags.heading2, fontSize: "1.55em", fontFamily: "var(--fonts-serif)", fontWeight: "700" },
    { tag: tags.heading3, fontSize: "1.3em", fontFamily: "var(--fonts-serif)", fontWeight: "700" },
    { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: "700" },
    { tag: tags.strong, fontWeight: "700" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: [tags.link, tags.url], color: color("accent") },
    { tag: tags.monospace, fontFamily: "var(--fonts-mono)", fontSize: "0.9em", color: color("sky") },
    // Marks (#, *, -, >, backticks): `list` would color whole list items, so it has no rule.
    { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], color: color("muted") },
]);

export const editorHighlighting = syntaxHighlighting(markdownHighlight);
