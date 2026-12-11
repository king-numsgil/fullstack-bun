// Live preview, the Obsidian way: the source stays Markdown, and what the cursor is not in
// is drawn as it will read. Formatting marks hide, math renders (Temml, the same library
// as the server), images show, and [[links]] become chips. Touching a piece with the
// cursor or a selection shows its source again.
//
// A state field, not a view plugin: display math can span lines, and only decorations
// provided directly by state may replace line breaks.
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { StateEffect, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import type { SyntaxNode, Tree } from "@lezer/common";
import { findMath } from "@/app/markdown/math.ts";
import { isRulesTarget, rulesTarget } from "@/app/markdown/rules-links.ts";
import { ImageWidget, MathWidget, UploadingWidget, WikilinkWidget } from "./widgets.ts";

/** The space's note titles, lowercased, so [[links]] to notes that do not exist show it. Null: not known yet. */
export const setNoteTitles = StateEffect.define<Set<string> | null>();

const noteTitles = StateField.define<Set<string> | null>({
    create: () => null,
    update(value, transaction) {
        for (const effect of transaction.effects) {
            if (effect.is(setNoteTitles)) value = effect.value;
        }
        return value;
    },
});

/** `[[target]]`, `[[target#section]]`, `[[target|label]]`; `\|` too (a table's escaped bar, as in Obsidian). */
const WIKILINK = /\[\[([^\]|#\n]*?)(#[^\]|\n]*?)?(?:\\?\|([^\]\n]*))?\]\]/g;
/** `![alt](url)`, the address optionally in angle brackets. */
const IMAGE = /^!\[([^\]]*)\]\(\s*<?([^)\s>]*)>?/;
/** An upload that is not an image (server/files.ts stores those as .txt, .zip or .bin): its source stays. */
const ATTACHMENT = /\/spaces\/[0-9A-Z]{26}\/[0-9A-Z]{26}\.(txt|zip|bin)$/;
const CODE = new Set(["InlineCode", "FencedCode", "CodeBlock"]);
/** Marks hidden while the cursor is outside the span they belong to. */
const SPAN_MARKS = new Set(["EmphasisMark", "StrikethroughMark", "CodeMark"]);

function build(state: EditorState): DecorationSet {
    const tree: Tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
    const touched = (from: number, to: number) =>
        state.selection.ranges.some((range) => range.from <= to && range.to >= from);
    const decorations: Range<Decoration>[] = [];
    // What is already replaced: replacements may not overlap.
    const taken: [number, number][] = [];
    const free = (from: number, to: number) => !taken.some(([a, b]) => from < b && to > a);
    const replace = (from: number, to: number, decoration: Decoration) => {
        if (from < to && free(from, to)) {
            taken.push([from, to]);
            decorations.push(decoration.range(from, to));
        }
    };
    const hide = (from: number, to: number) => replace(from, to, Decoration.replace({}));
    const inCode = (pos: number) => {
        for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
            if (CODE.has(node.name)) return true;
        }
        return false;
    };

    // Math first: its source must not be read as Markdown (a `_` inside is not emphasis).
    for (const piece of findMath(state.doc.toString())) {
        if (touched(piece.from, piece.to)) {
            taken.push([piece.from, piece.to]);
            continue;
        }
        const start = state.doc.lineAt(piece.from);
        const end = state.doc.lineAt(piece.to);
        const widget = new MathWidget(piece.tex, piece.display);
        if (start.number === end.number) {
            replace(piece.from, piece.to, Decoration.replace({ widget }));
        } else if (piece.from === start.from && piece.to === end.to) {
            replace(piece.from, piece.to, Decoration.replace({ widget, block: true }));
        } else {
            // Display math sharing its lines with text: left as source.
            taken.push([piece.from, piece.to]);
        }
    }

    tree.iterate({
        enter(node) {
            if (CODE.has(node.name) && node.name !== "InlineCode") return false;
            if (node.name === "Image") {
                if (!touched(node.from, node.to)) {
                    const match = IMAGE.exec(state.sliceDoc(node.from, node.to));
                    const url = match?.[2] ?? "";
                    if (url.startsWith("uploading:")) {
                        replace(
                            node.from,
                            node.to,
                            Decoration.replace({ widget: new UploadingWidget(match?.[1] ?? "") }),
                        );
                    } else if (/^(https?:\/\/|\/)/.test(url) && !ATTACHMENT.test(url)) {
                        replace(
                            node.from,
                            node.to,
                            Decoration.replace({ widget: new ImageWidget(url, match?.[1] ?? "") }),
                        );
                    }
                }
                return false;
            }
            if (node.name === "Link") {
                const marks = node.node.getChildren("LinkMark");
                const hasUrl = node.node.getChild("URL") !== null;
                if (hasUrl && marks.length >= 2 && !touched(node.from, node.to)) {
                    const textEnd = marks[1]!.from;
                    hide(node.from, node.from + 1);
                    if (free(node.from + 1, textEnd)) {
                        decorations.push(Decoration.mark({ class: "cm-link-text" }).range(node.from + 1, textEnd));
                    }
                    hide(textEnd, node.to);
                }
                return;
            }
            if (node.name === "HeaderMark") {
                const heading = node.node.parent;
                if (heading?.name.startsWith("ATXHeading") && !touched(heading.from, heading.to)) {
                    // The space after an opening mark goes with it.
                    const after = state.sliceDoc(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
                    hide(node.from, after);
                }
                return;
            }
            if (SPAN_MARKS.has(node.name)) {
                const span = node.node.parent;
                if (span && !touched(span.from, span.to)) hide(node.from, node.to);
            }
        },
    });

    const titles = state.field(noteTitles);
    for (let n = 1; n <= state.doc.lines; n++) {
        const line = state.doc.line(n);
        for (const match of line.text.matchAll(WIKILINK)) {
            const from = line.from + match.index;
            const to = from + match[0].length;
            if (touched(from, to) || inCode(from)) continue;
            const target = match[1]!.trim();
            // A link to the rules shows the entry as written, without its kind (only the server
            // knows whether it exists); a kind the rules do not have shows as missing.
            const rules = rulesTarget(target);
            const label = match[3]?.trim() || (rules ? rules.name : target + (match[2] ?? ""));
            const missing = isRulesTarget(target)
                ? rules === null
                : titles !== null && target !== "" && !titles.has(target.toLowerCase());
            replace(from, to, Decoration.replace({ widget: new WikilinkWidget(label, missing) }));
        }
    }

    return Decoration.set(decorations, true);
}

const decorations = StateField.define<DecorationSet>({
    create: build,
    update(value, transaction) {
        const titlesChanged = transaction.effects.some((effect) => effect.is(setNoteTitles));
        return transaction.docChanged || transaction.selection || titlesChanged ? build(transaction.state) : value;
    },
    provide: (field) => EditorView.decorations.from(field),
});

export const livePreview = [noteTitles, decorations];
