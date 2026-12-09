// ```vars blocks: a note's named values and functions, one per line.
//
//   ```vars
//   // A comment.
//   Encumbrance = Gold / Weight
//   Speed = choice(Encumbrance > 20, 20, 30)
//   drag(v, cd) =
//       0.5 * 1.225 * pow(v, 2) * cd
//   ```
//
// A line that starts with a space or a tab carries on the definition above it. A value reads
// like a property, everywhere (`Speed`, `Owner.Speed`, `this.Speed`); a function is called
// `drag(v, 0.3)` in its note and `[[Physics]].drag(v, 0.3)` elsewhere. Both are computed in
// their own note (app/markdown/compute/evaluate.ts). Parsed here (shared), so the server and
// the browser read them alike.
import { findBlocks } from "../blocks.ts";
import { QueryError, type Expression } from "./ast.ts";
import { fieldKey, PROPERTY_NAME } from "./fields.ts";
import { functionNamed } from "./functions.ts";
import { expressionParser, KEYWORDS, takes } from "./parse.ts";

export interface Definition {
    /** As written. */
    name: string;
    /** `fieldKey(name)`: what reads it, ignoring case. */
    key: string;
    /** A function's parameters, as written; null for a value. */
    params: string[] | null;
    expression: Expression;
    /** The expression as written, spaces collapsed. */
    source: string;
}

/** What a block (or a note's blocks together) define, and what is wrong in them. */
export interface VarsBlock {
    definitions: Definition[];
    /** Mistakes with the line in the block (or, from `noteVars`, in the note's body). */
    mistakes: QueryError[];
}

/** Words a definition cannot be named: the language's own, `this` and `file`. */
const RESERVED = new Set([...KEYWORDS, "this", "file"]);

/** Why `name` cannot name a value or a function (or a parameter), or null when it can. */
export function definitionNameProblem(name: string): string | null {
    if (!PROPERTY_NAME.test(name)) return `"${name}" cannot be a name: use letters and digits, starting with a letter`;
    if (RESERVED.has(name.toLowerCase())) return `"${name}" is a word of the language: choose another name`;
    return null;
}

/** A definition's label: `Speed`, or `drag(v, cd)`. */
export const signature = (definition: Definition) =>
    definition.params === null ? definition.name : `${definition.name}(${definition.params.join(", ")})`;

/** One definition, its lines as written (continuations included): `name = ...` or `name(a, b) = ...`. */
function parseDefinition(text: string): Definition {
    const { peek, next, fail, isPunct, describe, expression, written, end } = expressionParser(text);
    const nameToken = next();
    if (nameToken.kind !== "word" || nameToken.text.includes("."))
        fail(`Expected a name, then "=", found ${describe(nameToken)}`, nameToken);
    const nameProblem = definitionNameProblem(nameToken.text);
    if (nameProblem) fail(nameProblem, nameToken);
    if (functionNamed(nameToken.text))
        fail(`${nameToken.text} is a function of the language: choose another name`, nameToken);

    let params: string[] | null = null;
    if (isPunct("(")) {
        next();
        params = [];
        while (!isPunct(")")) {
            const param = next();
            if (param.kind !== "word") fail(`Expected a parameter's name, found ${describe(param)}`, param);
            const problem = definitionNameProblem(param.text);
            if (problem) fail(problem, param);
            if (params.some((p) => fieldKey(p) === fieldKey(param.text)))
                fail(`"${param.text}" is a parameter twice`, param);
            params.push(param.text);
            if (peek().text === ",") next();
            else if (!isPunct(")")) fail(`Expected "," or ")", found ${describe(peek())}`);
        }
        next();
    }
    const equals = next();
    if (equals.kind !== "op" || equals.text !== "=") fail(`Expected "=", found ${describe(equals)}`, equals);
    const first = peek();
    if (first.kind === "end") fail(`Expected what ${nameToken.text} is, after "="`, first);
    const parsed = expression();
    const source = written(first);
    end();
    return { name: nameToken.text, key: fieldKey(nameToken.text), params, expression: parsed, source };
}

/** A block's definitions, in order, and its mistakes (lines counted in the block, from 1). */
export function parseVars(content: string): VarsBlock {
    const lines = content.split("\n");
    const definitions: Definition[] = [];
    const mistakes: QueryError[] = [];
    // Each definition: its first line, then its continuations (comments kept as empty lines, so lines count right).
    const groups: { start: number; lines: string[] }[] = [];
    lines.forEach((line, n) => {
        const text = /^\s*\/\//.test(line) ? "" : line;
        if (text.trim() === "") {
            groups.at(-1)?.lines.push("");
        } else if (/^\s/.test(text) && groups.length > 0) {
            groups.at(-1)!.lines.push(text);
        } else {
            groups.push({ start: n, lines: [text] });
        }
    });
    const seen = new Set<string>();
    for (const group of groups) {
        try {
            const definition = parseDefinition(group.lines.join("\n"));
            if (seen.has(definition.key)) {
                mistakes.push(new QueryError(`${definition.name} is defined twice`, group.start + 1, 1));
                continue;
            }
            seen.add(definition.key);
            definitions.push(definition);
        } catch (error) {
            if (!(error instanceof QueryError)) throw error;
            mistakes.push(new QueryError(error.detail, error.line + group.start, error.column));
        }
    }
    return { definitions, mistakes };
}

const VARS_FENCE: ReadonlySet<string> = new Set(["vars"]);

/** Each ```vars block in `body` (in callouts and containers too): its content and its first line in the body (from 1). */
export function varsBlocks(body: string, lineOffset = 0, depth = 0): { content: string; line: number }[] {
    if (depth > 8) return [];
    return findBlocks(body, VARS_FENCE).flatMap((block) =>
        block.kind === "fence"
            ? [{ content: block.content, line: lineOffset + block.startLine + 1 }]
            : varsBlocks(block.content, lineOffset + block.startLine + 1, depth + 1),
    );
}

/**
 * Everything a note's body defines, by key (the first of a name wins), and the mistakes,
 * each with its line in the body.
 */
export function noteVars(body: string): { definitions: Map<string, Definition>; mistakes: QueryError[] } {
    return mergeBlocks(varsBlocks(body));
}

/**
 * What a note's ```vars blocks define, from their contents alone (the `notes.vars` column):
 * the same as `noteVars` of its body, without the body.
 */
export function storedVars(contents: readonly string[]): Map<string, Definition> {
    return mergeBlocks(contents.map((content) => ({ content, line: 0 }))).definitions;
}

/** Blocks' definitions together, by key (the first of a name wins); mistakes with `line` added. */
function mergeBlocks(blocks: readonly { content: string; line: number }[]) {
    const definitions = new Map<string, Definition>();
    const mistakes: QueryError[] = [];
    for (const block of blocks) {
        const parsed = parseVars(block.content);
        // The block's own line 1 is the body's line after its fence.
        for (const mistake of parsed.mistakes)
            mistakes.push(new QueryError(mistake.detail, mistake.line + block.line, mistake.column));
        for (const definition of parsed.definitions) {
            if (definitions.has(definition.key)) {
                mistakes.push(new QueryError(`${definition.name} is defined twice`, block.line, 1));
            } else {
                definitions.set(definition.key, definition);
            }
        }
    }
    return { definitions, mistakes };
}

/**
 * Checks the calls to `this` note's functions (`drag(v)`, `this.drag(v)`) in `expression`:
 * each must be a function `functions` has, with as many arguments as it takes. Calls into
 * other notes are only known when they run (and give nothing when wrong).
 */
export function checkCalls(expression: Expression, functions: ReadonlyMap<string, Definition> | null): void {
    switch (expression.kind) {
        case "apply": {
            if (expression.of.kind === "this") {
                const found = functions?.get(fieldKey(expression.name));
                if (!found || found.params === null)
                    throw new QueryError(`No function "${expression.name}"`, expression.line, expression.column);
                if (found.params.length !== expression.args.length)
                    throw new QueryError(
                        `${expression.name} takes ${takes(found.params.length, found.params.length)}, found ${expression.args.length}`,
                        expression.line,
                        expression.column,
                    );
            } else if (expression.of.kind === "value") {
                checkCalls(expression.of.value, functions);
            }
            for (const arg of expression.args) checkCalls(arg, functions);
            return;
        }
        case "call":
            for (const arg of expression.args) checkCalls(arg, functions);
            return;
        case "field":
            if (expression.of.kind === "value") checkCalls(expression.of.value, functions);
            return;
        case "negate":
        case "not":
            checkCalls(expression.operand, functions);
            return;
        case "arithmetic":
        case "compare":
        case "and":
        case "or":
            checkCalls(expression.left, functions);
            checkCalls(expression.right, functions);
            return;
        case "literal":
            return;
    }
}

/**
 * Why a note with this body and these properties cannot be saved: its ```vars blocks' mistakes,
 * names that are also a property's, and calls to functions it does not define.
 */
export function varsProblems(body: string, propertyNames: readonly string[]): string[] {
    const blocks = varsBlocks(body);
    if (blocks.length === 0) return [];
    const { definitions, mistakes } = noteVars(body);
    const problems = mistakes.map((mistake) => `In a vars block: ${mistake.message}`);
    const properties = new Set(propertyNames.map(fieldKey));
    for (const definition of definitions.values()) {
        if (properties.has(definition.key))
            problems.push(`${definition.name} is both a property and a vars name: rename one of them`);
        try {
            checkCalls(definition.expression, definitions);
        } catch (error) {
            if (!(error instanceof QueryError)) throw error;
            problems.push(`In a vars block, ${signature(definition)}: ${error.detail}`);
        }
    }
    return problems;
}
