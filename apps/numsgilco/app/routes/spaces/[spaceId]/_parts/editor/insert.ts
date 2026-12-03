// Putting blocks into the text: images, and the Insert menu's templates (app/markdown/snippets.ts).
import type { EditorView } from "@codemirror/view";
import type { Snippet } from "@/app/markdown/snippets.ts";

export interface BlockOptions {
    /** What to replace (default: nothing, at the cursor). */
    from?: number;
    to?: number;
    /** What to select in the inserted text, as offsets into it (default: the cursor after it). */
    select?: [number, number];
}

/** Puts `markdown` on lines of its own: a blank line before and after unless one is there. */
export function insertBlock(view: EditorView, markdown: string, options: BlockOptions = {}): void {
    const doc = view.state.doc;
    const from = options.from ?? view.state.selection.main.head;
    const to = options.to ?? from;
    const before = doc.sliceString(Math.max(0, from - 2), from);
    const after = doc.sliceString(to, to + 2);
    // Nothing but whitespace on a side: no separating line needed there.
    const lead =
        doc.sliceString(0, from).trim() === "" || before === "\n\n" ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const trail = doc.sliceString(to).trim() === "" || after === "\n\n" ? "" : after.startsWith("\n") ? "\n" : "\n\n";
    const start = from + lead.length;
    const [anchor, head] = options.select ?? [markdown.length, markdown.length];
    view.dispatch({
        changes: { from, to, insert: `${lead}${markdown}${trail}` },
        selection: { anchor: start + anchor, head: start + head },
        scrollIntoView: true,
        userEvent: "input",
    });
}

/**
 * Inserts a template at the cursor or, with text selected, around the selected lines (whole
 * lines: a block cannot start mid-line). What to type over first comes back selected.
 */
export function insertSnippet(view: EditorView, snippet: Snippet): void {
    const doc = view.state.doc;
    const range = view.state.selection.main;
    const from = range.empty ? range.head : doc.lineAt(range.from).from;
    // A selection dragged down to the start of the next line does not take that line.
    const end = !range.empty && range.to === doc.lineAt(range.to).from ? range.to - 1 : range.to;
    const to = range.empty ? range.head : doc.lineAt(end).to;
    const insertion = snippet.insert(range.empty ? "" : doc.sliceString(from, to));
    insertBlock(view, insertion.text, { from, to, select: insertion.select });
    view.focus();
}
