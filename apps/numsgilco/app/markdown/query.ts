// The query language of ```query blocks: a subset of Obsidian Dataview's (DQL), so simple
// Dataview queries work as written. Parsed here (shared: plain TypeScript), run on the
// server (server/query/). The reference is docs/queries.md: change it with the language.
//
//   table Class, Level as "Lvl"     the output: list (the default), table or cards, and fields to show
//   from #character and -[[Graveyard]]  where from: #tags (sub-tags included) and [[notes]] (what is inside
//                                   them), with and, or, - (not) and parentheses. Default: the whole space.
//   where Level >= 3 and Status != "dead"   which notes: = != < <= > >= contains like, and or not, parentheses.
//                                   Text ignores case. `like` is SQL's: % any run of characters, _ one.
//   sort Level desc, title          the order. limit 20: how many.
//
// Keywords ignore case; clauses come in any order, and several `where` all apply. Fields are
// the note's properties by name (ignoring case, spaces, - and _: `hit-points` is "Hit points"),
// and what the app knows of it under `file.`: file.title, file.tags, file.createdAt,
// file.updatedAt, file.parent, file.owner (Dataview's file.name, file.ctime, file.mtime,
// file.cday, file.mday too); any other file. name is a mistake.

export type OutputKind = "list" | "table" | "cards";
export const OUTPUT_KINDS: readonly OutputKind[] = ["list", "table", "cards"];

/**
 * The `file.` fields (what the app knows of a note), as written in the reference; Dataview's
 * names after them. Names compare by `fieldKey`. server/query/evaluate.ts gives each a value
 * (tests/query.test.ts keeps the two lists equal). Any other `file.` name is a mistake.
 */
export const FILE_FIELDS: readonly string[] = ["title", "tags", "createdAt", "updatedAt", "parent", "owner"];
export const DATAVIEW_FILE_FIELDS: readonly string[] = ["name", "ctime", "mtime", "cday", "mday"];

/** A field name compared: ignoring case, spaces, - and _ (`hit-points` is "Hit points"). */
export const fieldKey = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "");

/** The `file.` field's key, for a name starting with `file.`; null for a property's name. */
export function fileFieldKey(name: string): string | null {
    const match = /^\s*file\.(.*)$/i.exec(name);
    return match ? fieldKey(match[1]!) : null;
}

const KNOWN_FILE_FIELDS = new Set([...FILE_FIELDS, ...DATAVIEW_FILE_FIELDS].map(fieldKey));

export interface Column {
    field: string;
    label: string;
}

export type Source =
    | { kind: "tag"; tag: string }
    | { kind: "note"; title: string }
    | { kind: "not"; source: Source }
    | { kind: "and" | "or"; left: Source; right: Source };

export type Operator = "=" | "!=" | "<" | "<=" | ">" | ">=" | "contains" | "like";

export type Expression =
    | { kind: "field"; name: string }
    | { kind: "literal"; value: string }
    | { kind: "compare"; op: Operator; left: Expression; right: Expression }
    | { kind: "not"; operand: Expression }
    | { kind: "and" | "or"; left: Expression; right: Expression };

export interface SortKey {
    field: string;
    descending: boolean;
}

export interface Query {
    output: OutputKind;
    columns: Column[];
    from: Source | null;
    where: Expression | null;
    sort: SortKey[];
    limit: number | null;
}

/** A mistake in a query, with where it is (1-based). */
export class QueryError extends Error {
    constructor(
        message: string,
        readonly line: number,
        readonly column: number,
    ) {
        super(`Line ${line}, column ${column}: ${message}`);
    }
}

// ---------------------------------------------------------------------------------------
// Tokens.

type TokenKind = "word" | "string" | "number" | "tag" | "link" | "op" | "punct" | "end";

interface Token {
    kind: TokenKind;
    text: string;
    line: number;
    column: number;
}

const KEYWORDS = new Set([
    "list",
    "table",
    "cards",
    "from",
    "where",
    "sort",
    "limit",
    "and",
    "or",
    "not",
    "asc",
    "desc",
    "ascending",
    "descending",
    "as",
    "contains",
    "like",
]);
const CLAUSES = new Set(["from", "where", "sort", "limit"]);

function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let line = 1;
    let lineStart = 0;
    let i = 0;
    const push = (kind: TokenKind, text: string, at: number) =>
        tokens.push({ kind, text, line, column: at - lineStart + 1 });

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
            push("string", string[1]!.replace(/\\(.)/g, "$1"), i);
            i += string[0].length;
            continue;
        }
        if (char === '"') throw new QueryError("This text has no closing quote", line, i - lineStart + 1);
        const link = rest.match(/^\[\[([^\]\n]*)\]\]/);
        if (link) {
            push("link", link[1]!.split(/[|#]/)[0]!.trim(), i);
            i += link[0].length;
            continue;
        }
        const tag = rest.match(/^#([\w/-]+)/);
        if (tag) {
            push("tag", tag[1]!, i);
            i += tag[0].length;
            continue;
        }
        const number = rest.match(/^-?\d+(\.\d+)?(?![\w-])/);
        if (number) {
            push("number", number[0], i);
            i += number[0].length;
            continue;
        }
        const op = rest.match(/^(!=|<=|>=|==|=|<|>|!)/);
        if (op) {
            push("op", op[1] === "==" ? "=" : op[1]!, i);
            i += op[0].length;
            continue;
        }
        if ("(),-".includes(char)) {
            push("punct", char, i);
            i++;
            continue;
        }
        const word = rest.match(/^[A-Za-z_][\w.-]*/);
        if (word) {
            push("word", word[0], i);
            i += word[0].length;
            continue;
        }
        throw new QueryError(`Unexpected "${char}"`, line, i - lineStart + 1);
    }
    tokens.push({ kind: "end", text: "", line, column: i - lineStart + 1 });
    return tokens;
}

// ---------------------------------------------------------------------------------------
// Parser.

export function parseQuery(source: string): Query {
    const tokens = tokenize(source);
    let at = 0;
    const peek = () => tokens[at]!;
    const next = () => tokens[at++]!;
    const fail = (message: string, token = peek()): never => {
        throw new QueryError(message, token.line, token.column);
    };
    const isWord = (word: string, token = peek()) => token.kind === "word" && token.text.toLowerCase() === word;
    // Output kinds end a clause too, so a misplaced one gets its own message.
    const isClause = (token = peek()) =>
        token.kind === "end" ||
        (token.kind === "word" &&
            (CLAUSES.has(token.text.toLowerCase()) || OUTPUT_KINDS.includes(token.text.toLowerCase() as OutputKind)));
    const describe = (token: Token) => (token.kind === "end" ? "the end" : `"${token.text}"`);

    const query: Query = { output: "list", columns: [], from: null, where: null, sort: [], limit: null };

    /** A field's name, refused when it is a `file.` name the app does not know. */
    const known = (token: Token): string => {
        const key = fileFieldKey(token.text);
        if (key !== null && !KNOWN_FILE_FIELDS.has(key)) {
            fail(`No field "${token.text}": file. has ${FILE_FIELDS.map((name) => `file.${name}`).join(", ")}`, token);
        }
        return token.text;
    };

    const fieldName = (): string => {
        const token = peek();
        if (token.kind === "string" || (token.kind === "word" && !KEYWORDS.has(token.text.toLowerCase()))) {
            next();
            return known(token);
        }
        return fail(`Expected a field name, found ${describe(token)}`);
    };

    // The output, and the fields it shows.
    const first = peek();
    if (first.kind === "word" && OUTPUT_KINDS.includes(first.text.toLowerCase() as OutputKind)) {
        next();
        query.output = first.text.toLowerCase() as OutputKind;
        while (!isClause()) {
            const field = fieldName();
            let label = field;
            if (isWord("as")) {
                next();
                const name = next();
                if (name.kind !== "string" && name.kind !== "word")
                    fail(`Expected a label after "as", found ${describe(name)}`, name);
                label = name.text;
            }
            query.columns.push({ field, label });
            if (peek().text === ",") next();
            else if (!isClause())
                fail(`Expected "," or a clause (from, where, sort, limit), found ${describe(peek())}`);
        }
    }

    // from: sources.
    const sources = (): Source => {
        let left = sourceAnd();
        while (isWord("or")) {
            next();
            left = { kind: "or", left, right: sourceAnd() };
        }
        return left;
    };
    const sourceAnd = (): Source => {
        let left = sourceUnary();
        while (isWord("and")) {
            next();
            left = { kind: "and", left, right: sourceUnary() };
        }
        return left;
    };
    const sourceUnary = (): Source => {
        const token = next();
        if (token.text === "-" || (token.kind === "op" && token.text === "!") || isWord("not", token)) {
            return { kind: "not", source: sourceUnary() };
        }
        if (token.kind === "tag") return { kind: "tag", tag: token.text };
        if (token.kind === "link") return { kind: "note", title: token.text };
        if (token.text === "(") {
            const inner = sources();
            if (next().text !== ")") fail('Expected ")"', tokens[at - 1]);
            return inner;
        }
        return fail(`Expected a #tag or a [[note]], found ${describe(token)}`, token);
    };

    // where: expressions.
    const expression = (): Expression => {
        let left = conjunction();
        while (isWord("or")) {
            next();
            left = { kind: "or", left, right: conjunction() };
        }
        return left;
    };
    const conjunction = (): Expression => {
        let left = negation();
        while (isWord("and")) {
            next();
            left = { kind: "and", left, right: negation() };
        }
        return left;
    };
    const negation = (): Expression => {
        if (isWord("not") || (peek().kind === "op" && peek().text === "!")) {
            next();
            return { kind: "not", operand: negation() };
        }
        return comparison();
    };
    const comparison = (): Expression => {
        const left = operand();
        const token = peek();
        let op: Operator | null = null;
        if (token.kind === "op" && token.text !== "!") op = token.text as Operator;
        else if (isWord("contains")) op = "contains";
        else if (isWord("like")) op = "like";
        if (op === null) return left;
        next();
        return { kind: "compare", op, left, right: operand() };
    };
    const operand = (): Expression => {
        const token = peek();
        if (token.text === "(") {
            next();
            const inner = expression();
            if (next().text !== ")") fail('Expected ")"', tokens[at - 1]);
            return inner;
        }
        if (token.kind === "number" || token.kind === "string") {
            next();
            return { kind: "literal", value: token.text };
        }
        if (token.kind === "tag") {
            next();
            return { kind: "literal", value: token.text };
        }
        if (token.kind === "link") {
            next();
            return { kind: "literal", value: token.text };
        }
        if (token.kind === "word" && !KEYWORDS.has(token.text.toLowerCase())) {
            next();
            return { kind: "field", name: known(token) };
        }
        return fail(`Expected a field or a value, found ${describe(token)}`);
    };

    while (peek().kind !== "end") {
        const clause = next();
        const name = clause.kind === "word" ? clause.text.toLowerCase() : "";
        if (name === "from") {
            if (query.from !== null) fail('Only one "from" per query', clause);
            query.from = sources();
        } else if (name === "where") {
            const condition = expression();
            query.where = query.where === null ? condition : { kind: "and", left: query.where, right: condition };
        } else if (name === "sort") {
            let first = true;
            do {
                if (!first) next();
                first = false;
                const field = fieldName();
                let descending = false;
                if (isWord("desc") || isWord("descending")) {
                    next();
                    descending = true;
                } else if (isWord("asc") || isWord("ascending")) {
                    next();
                }
                query.sort.push({ field, descending });
            } while (peek().text === ",");
        } else if (name === "limit") {
            const count = next();
            if (count.kind !== "number" || !/^\d+$/.test(count.text))
                fail(`Expected a whole number after "limit", found ${describe(count)}`, count);
            query.limit = Number(count.text);
        } else if (OUTPUT_KINDS.includes(name as OutputKind)) {
            fail(`"${clause.text}" goes first, before the clauses`, clause);
        } else {
            fail(`Expected a clause (from, where, sort, limit), found ${describe(clause)}`, clause);
        }
        if (!isClause()) fail(`Unexpected ${describe(peek())}`);
    }
    return query;
}
