// Completion of [[links]]: typing `[[` offers the space's note titles, and picking one
// closes the link unless it already is.
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";

/** A completion source for `[[`, reading the titles when it is asked (they change live). */
export function completeLinks(titles: () => readonly string[]) {
    return (context: CompletionContext): CompletionResult | null => {
        const typed = context.matchBefore(/\[\[[^\]|#\n]*$/);
        if (!typed) {
            return null;
        }
        const from = typed.from + 2;
        const closed = context.state.sliceDoc(context.pos, context.pos + 2) === "]]";
        const options: Completion[] = titles().map((title) => ({
            label: title,
            type: "text",
            apply: closed ? title : `${title}]]`,
        }));
        return { from, options, validFor: /^[^\]|#\n]*$/ };
    };
}
