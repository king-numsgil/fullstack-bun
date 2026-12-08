// The parser: a query's text to a Query (ast.ts), or a QueryError saying what is wrong and
// where. Expressions are the same everywhere a value goes: the output's fields, `where`
// and `sort`.
//
//   or  <  and  <  not  <  comparisons (= != < <= > >= contains like)  <  + -  <  * / %
//   <  unary -  <  values: numbers, "text", true, false, #tag, [[note]], fields, calls, (...)
import {
    OUTPUT_KINDS,
    QueryError,
    type Arithmetic,
    type Column,
    type Expression,
    type FieldOf,
    type Operator,
    type OutputKind,
    type Query,
    type SortKey,
    type Source,
} from "./ast.ts";
import { fieldKey, fileFieldKey, isFileField, unknownFileField } from "./fields.ts";
import { functionNamed } from "./functions.ts";
import { tokenize, type Token } from "./tokens.ts";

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
    "true",
    "false",
]);
const CLAUSES = new Set(["from", "where", "sort", "limit"]);
const DIRECTIONS = new Set(["asc", "desc", "ascending", "descending"]);

const arguments_ = (count: number) => `${count} argument${count === 1 ? "" : "s"}`;

export function parseQuery(source: string): Query {
    const tokens = tokenize(source);
    let at = 0;
    const peek = (ahead = 0) => tokens[Math.min(at + ahead, tokens.length - 1)]!;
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
    const expect = (text: string) => {
        if (next().text !== text) fail(`Expected "${text}"`, tokens[at - 1]);
    };

    const query: Query = { output: "list", columns: [], from: null, where: null, sort: [], limit: null };

    // ---------------------------------------------------------------------------------------
    // Fields.

    /** A field written as one word: `Level`, `file.title`, `this.budget`, `owner.faction`. */
    const fieldPath = (token: Token): Expression => {
        const segments = token.text.split(".");
        if (segments.some((segment) => segment === "")) fail(`"${token.text}" is not a field name`, token);
        let of: FieldOf = { kind: "row" };
        let i = 0;
        if (segments[0]!.toLowerCase() === "this") {
            if (segments.length === 1)
                fail('"this" is the note the query is in: name one of its fields, like this.budget', token);
            of = { kind: "this" };
            i = 1;
        }
        let field: Expression | null = null;
        while (i < segments.length) {
            const segment = segments[i]!;
            if (segment.toLowerCase() === "file" && i + 1 < segments.length) {
                const name = segments[i + 1]!;
                if (!isFileField(name)) fail(unknownFileField(`${segment}.${name}`), token);
                field = { kind: "field", of, name: fieldKey(name), file: true };
                i += 2;
            } else {
                field = { kind: "field", of, name: segment, file: false };
                i += 1;
            }
            of = { kind: "value", value: field };
        }
        return field!;
    };

    /** A field written in double quotes (a column or a sort key that is only that): its name as is. */
    const quotedField = (token: Token): Expression => {
        const key = fileFieldKey(token.text);
        if (key === null) return { kind: "field", of: { kind: "row" }, name: token.text, file: false };
        if (!isFileField(key)) fail(unknownFileField(token.text.trim()), token);
        return { kind: "field", of: { kind: "row" }, name: key, file: true };
    };

    // ---------------------------------------------------------------------------------------
    // Expressions.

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
        const left = additive();
        const token = peek();
        let op: Operator | null = null;
        if (token.kind === "op" && ["=", "!=", "<", "<=", ">", ">="].includes(token.text)) op = token.text as Operator;
        else if (isWord("contains")) op = "contains";
        else if (isWord("like")) op = "like";
        if (op === null) return left;
        next();
        return { kind: "compare", op, left, right: additive() };
    };
    const additive = (): Expression => {
        let left = multiplicative();
        for (;;) {
            const token = peek();
            const op: Arithmetic | null =
                token.text === "+" && token.kind === "op" ? "+" : token.text === "-" ? "-" : null;
            if (op === null) return left;
            next();
            left = { kind: "arithmetic", op, left, right: multiplicative() };
        }
    };
    const multiplicative = (): Expression => {
        let left = unary();
        for (;;) {
            const token = peek();
            if (token.kind !== "op" || !["*", "/", "%"].includes(token.text)) return left;
            next();
            left = { kind: "arithmetic", op: token.text as Arithmetic, left, right: unary() };
        }
    };
    const unary = (): Expression => {
        if (peek().text === "-" && peek().kind === "punct") {
            next();
            const operand = unary();
            // -3 is a number, not "3 negated": it reads better in a label, and is the same.
            if (operand.kind === "literal" && typeof operand.value === "number")
                return { kind: "literal", value: -operand.value };
            return { kind: "negate", operand };
        }
        return value();
    };
    const call = (token: Token): Expression => {
        const spec = functionNamed(token.text);
        if (!spec) return fail(`No function "${token.text}"`, token);
        expect("(");
        const args: Expression[] = [];
        if (peek().text !== ")") {
            args.push(expression());
            while (peek().text === ",") {
                next();
                args.push(expression());
            }
        }
        expect(")");
        if (args.length < spec.min || args.length > spec.max) {
            const takes =
                spec.min === spec.max
                    ? arguments_(spec.min)
                    : spec.max === Infinity
                      ? `at least ${arguments_(spec.min)}`
                      : `${spec.min} to ${arguments_(spec.max)}`;
            fail(`${token.text} takes ${takes}, found ${args.length}`, token);
        }
        return { kind: "call", name: token.text.toLowerCase(), args };
    };
    const value = (): Expression => {
        const token = peek();
        if (token.text === "(" && token.kind === "punct") {
            next();
            const inner = expression();
            expect(")");
            return inner;
        }
        if (token.kind === "number") {
            next();
            return { kind: "literal", value: Number(token.text) };
        }
        if (token.kind === "string" || token.kind === "tag" || token.kind === "link") {
            next();
            return { kind: "literal", value: token.text };
        }
        if (isWord("true") || isWord("false")) {
            next();
            return { kind: "literal", value: token.text.toLowerCase() === "true" };
        }
        if (token.kind === "word" && peek(1).text === "(" && peek(1).kind === "punct" && !token.text.includes(".")) {
            next();
            return call(token);
        }
        if (token.kind === "word" && !KEYWORDS.has(token.text.toLowerCase())) {
            next();
            return fieldPath(token);
        }
        return fail(`Expected a field or a value, found ${describe(token)}`);
    };

    /**
     * An expression in the output or `sort`, and how it was written. A quoted text alone is a
     * field's name there (`"Hit points"`), as it always was; anywhere else it is text.
     */
    const item = (): { expression: Expression; written: string } => {
        const first = peek();
        const after = peek(1);
        const alone =
            after.text === "," ||
            isClause(after) ||
            isWord("as", after) ||
            (after.kind === "word" && DIRECTIONS.has(after.text.toLowerCase()));
        if (first.kind === "string" && alone) {
            next();
            return { expression: quotedField(first), written: first.text };
        }
        const parsed = expression();
        return { expression: parsed, written: source.slice(first.start, tokens[at - 1]!.end).replace(/\s+/g, " ") };
    };

    // ---------------------------------------------------------------------------------------
    // The output, and the fields it shows.

    const first = peek();
    if (first.kind === "word" && OUTPUT_KINDS.includes(first.text.toLowerCase() as OutputKind)) {
        next();
        query.output = first.text.toLowerCase() as OutputKind;
        while (!isClause()) {
            const { expression: parsed, written } = item();
            let label = written;
            if (isWord("as")) {
                next();
                const name = next();
                if (name.kind !== "string" && name.kind !== "word")
                    fail(`Expected a label after "as", found ${describe(name)}`, name);
                label = name.text;
            }
            query.columns.push({ expression: parsed, label } satisfies Column);
            if (peek().text === ",") next();
            else if (!isClause())
                fail(`Expected "," or a clause (from, where, sort, limit), found ${describe(peek())}`);
        }
    }

    // ---------------------------------------------------------------------------------------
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
            expect(")");
            return inner;
        }
        return fail(`Expected a #tag or a [[note]], found ${describe(token)}`, token);
    };

    // ---------------------------------------------------------------------------------------
    // The clauses, in any order.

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
                const key: SortKey = { expression: item().expression, descending: false };
                if (isWord("desc") || isWord("descending")) {
                    next();
                    key.descending = true;
                } else if (isWord("asc") || isWord("ascending")) {
                    next();
                }
                query.sort.push(key);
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
