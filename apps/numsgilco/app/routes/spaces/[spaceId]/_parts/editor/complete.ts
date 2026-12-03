// Completion: `[[` offers the space's note titles (closing the link unless it already is),
// `:::` at the start of a line the constructs, and `> [!` the callout types.
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { CALLOUT_TYPES } from "@/app/markdown/callouts.ts";
import { CONTAINERS } from "@/app/markdown/constructs.ts";

/** `:::name` at the start of a line. */
export function completeConstructs(context: CompletionContext): CompletionResult | null {
    const typed = context.matchBefore(/^ {0,3}:{3,}[\w-]*$/);
    if (!typed) {
        const callout = context.matchBefore(/^ {0,3}>\s?\[![\w-]*$/);
        if (!callout) return null;
        return {
            from: callout.from + callout.text.indexOf("[!") + 2,
            options: CALLOUT_TYPES.map((type) => ({ label: type, type: "keyword", apply: `${type}] ` })),
            validFor: /^[\w-]*$/,
        };
    }
    const from = typed.from + typed.text.lastIndexOf(":") + 1;
    return {
        from,
        options: CONTAINERS.map((construct) => ({ label: construct.name, detail: construct.detail, type: "keyword" })),
        validFor: /^[\w-]*$/,
    };
}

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
