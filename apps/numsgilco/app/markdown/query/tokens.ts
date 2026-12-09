// A query's text as tokens, each with where it is (for mistakes, and for a column's label,
// which is the expression as written).
import { QueryError } from "./ast.ts";

export type TokenKind = "word" | "string" | "number" | "tag" | "link" | "op" | "punct" | "end";

export interface Token {
    kind: TokenKind;
    text: string;
    line: number;
    column: number;
    /** Offsets in the source: `source.slice(start, end)` is the token as written. */
    start: number;
    end: number;
}

export function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let line = 1;
    let lineStart = 0;
    let i = 0;
    const push = (kind: TokenKind, text: string, at: number, length: number) =>
        tokens.push({ kind, text, line, column: at - lineStart + 1, start: at, end: at + length });

    while (i < source.length) {
        const char = source[i]!;
        if (char === "\n") {
            i++;
            line++;
            lineStart = i;
            continue;
        }
        if (/\s/.test(char)) {
            i++;
            continue;
        }
        const rest = source.slice(i);
        const string = rest.match(/^"((?:[^"\\\n]|\\.)*)"/);
        if (string) {
            push("string", string[1]!.replace(/\\(.)/g, "$1"), i, string[0].length);
            i += string[0].length;
            continue;
        }
        if (char === '"') throw new QueryError("This text has no closing quote", line, i - lineStart + 1);
        const link = rest.match(/^\[\[([^\]\n]*)\]\]/);
        if (link) {
            push("link", link[1]!.split(/[|#]/)[0]!.trim(), i, link[0].length);
            i += link[0].length;
            continue;
        }
        const tag = rest.match(/^#([\w/-]+)/);
        if (tag) {
            push("tag", tag[1]!, i, tag[0].length);
            i += tag[0].length;
            continue;
        }
        // A date unquoted would be a subtraction (2026 - 12 - 3): say so instead.
        if (/^\d{4}-\d{2}-\d{2}/.test(rest)) {
            throw new QueryError(`A date goes in double quotes: "${rest.slice(0, 10)}"`, line, i - lineStart + 1);
        }
        // No sign: `-` before a number is the parser's (negation, or subtraction).
        const number = rest.match(/^\d+(\.\d+)?(?!\w)/);
        if (number) {
            push("number", number[0], i, number[0].length);
            i += number[0].length;
            continue;
        }
        const op = rest.match(/^(!=|<=|>=|==|=|<|>|!|\+|\*|\/|%)/);
        if (op) {
            push("op", op[1] === "==" ? "=" : op[1]!, i, op[0].length);
            i += op[0].length;
            continue;
        }
        // `[[Snik]].Faction`, `[[Physics]].drag(v)`: a dot right after a link reaches into the note.
        const previous = tokens.at(-1);
        if (char === "." && previous?.kind === "link" && previous.end === i) {
            push("punct", ".", i, 1);
            i++;
            continue;
        }
        if ("(),-".includes(char)) {
            push("punct", char, i, 1);
            i++;
            continue;
        }
        // Words hold dots (`file.title`, `owner.faction`), never `-`: property names are
        // letters and digits (PROPERTY_NAME), so `Gold-Weight` is a subtraction.
        const word = rest.match(/^[A-Za-z_][\w.]*/);
        if (word) {
            push("word", word[0], i, word[0].length);
            i += word[0].length;
            continue;
        }
        throw new QueryError(`Unexpected "${char}"`, line, i - lineStart + 1);
    }
    tokens.push({ kind: "end", text: "", line, column: i - lineStart + 1, start: i, end: i });
    return tokens;
}
