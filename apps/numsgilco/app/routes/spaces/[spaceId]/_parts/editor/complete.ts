// Completion: `[[` offers the space's note titles (closing the link unless it already is),
// and `spell:` / `feat:`, after which it offers the rules' entries by name;
// `:::` at the start of a line the constructs, `> [!` the callout types, and inside a
// ```query block the query language's words and the space's #tags.
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { CALLOUT_TYPES } from "@/app/markdown/callouts.ts";
import { CONTAINERS } from "@/app/markdown/constructs.ts";
import { FILE_FIELDS, FUNCTIONS, OUTPUT_KINDS } from "@/app/markdown/query.ts";
import { RULES_KINDS, type RulesKind } from "@/app/markdown/rules-links.ts";

const QUERY_WORDS: Completion[] = [
    ...OUTPUT_KINDS.map((kind) => ({ label: kind, detail: "output, first", type: "keyword" })),
    ...["from", "where", "sort", "limit"].map((clause) => ({ label: clause, detail: "clause", type: "keyword" })),
    ...["and", "or", "not", "contains", "like", "asc", "desc", "as", "true", "false"].map((word) => ({
        label: word,
        detail: "keyword",
        type: "keyword",
    })),
    ...FILE_FIELDS.map((field) => ({ label: `file.${field}`, detail: "field", type: "keyword" })),
    { label: "this.", detail: "the note the query is in", type: "keyword" },
    ...Object.entries(FUNCTIONS).map(([name, spec]) => ({
        label: name,
        detail: spec.signature,
        info: spec.summary,
        type: "function",
        apply: `${name}(`,
    })),
];

/** Whether `pos` is inside a ```query block. */
function inQuery(context: CompletionContext): boolean {
    for (
        let node: SyntaxNode | null = syntaxTree(context.state).resolveInner(context.pos, -1);
        node;
        node = node.parent
    ) {
        if (node.name === "FencedCode") {
            const info = node.getChild("CodeInfo");
            return info !== null && context.state.sliceDoc(info.from, info.to).trim().toLowerCase() === "query";
        }
    }
    return false;
}

/** Inside a ```query block: `#` offers the space's tags; a word, the language's words and built-in fields. */
export function completeQuery(tags: () => readonly string[]) {
    return (context: CompletionContext): CompletionResult | null => {
        if (!inQuery(context)) return null;
        const tag = context.matchBefore(/#[\w/-]*$/);
        if (tag) {
            return {
                from: tag.from + 1,
                options: tags().map((name) => ({ label: name, type: "constant" })),
                validFor: /^[\w/-]*$/,
            };
        }
        const word = context.matchBefore(/[A-Za-z_][\w.]*$/);
        if (!word && !context.explicit) return null;
        return {
            from: word?.from ?? context.pos,
            options: QUERY_WORDS,
            validFor: /^[\w.]*$/,
        };
    };
}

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

/** What `spell:` and `feat:` complete to, before a name is typed. */
const RULES_OPTIONS: Completion[] = RULES_KINDS.map((kind) => ({
    label: `${kind}:`,
    detail: `a Pathfinder ${kind}`,
    type: "keyword",
    boost: -1,
}));

/**
 * A completion source for `[[`, reading the titles when it is asked (they change live). After
 * `spell:` or `feat:`, the rules entries whose name holds what is typed, from `searchRules`.
 */
export function completeLinks(
    titles: () => readonly string[],
    searchRules: (kind: RulesKind, name: string) => Promise<string[]>,
) {
    return async (context: CompletionContext): Promise<CompletionResult | null> => {
        const typed = context.matchBefore(/\[\[[^\]|#\n]*$/);
        if (!typed) {
            return null;
        }
        const from = typed.from + 2;
        const closed = context.state.sliceDoc(context.pos, context.pos + 2) === "]]";
        const close = (text: string) => (closed ? text : `${text}]]`);
        const colon = typed.text.indexOf(":");
        const kind =
            colon === -1 ? undefined : RULES_KINDS.find((k) => k === typed.text.slice(2, colon).trim().toLowerCase());
        if (kind) {
            // Asked again on every keystroke (no validFor): the server does the matching.
            let names: string[];
            try {
                names = await searchRules(kind, typed.text.slice(colon + 1).trim());
            } catch {
                return null;
            }
            if (context.aborted) return null;
            return {
                from,
                options: names.map((name) => ({
                    label: `${kind}:${name}`,
                    type: "text",
                    apply: close(`${kind}:${name}`),
                })),
                filter: false,
            };
        }
        const options: Completion[] = [
            ...titles().map((title) => ({ label: title, type: "text", apply: close(title) })),
            ...RULES_OPTIONS,
        ];
        return { from, options, validFor: /^[^\]|#\n:]*$/ };
    };
}
