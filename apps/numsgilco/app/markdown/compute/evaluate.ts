// Running a parsed query (app/markdown/query.ts) over a space's notes: which match, in what
// order, and what each column shows. The result is data (rows of cells), not HTML: outputs.ts
// draws it in a note, and any other caller can show it its own way. Shared: the server runs it
// to render a page, and the browser will run it to recompute one (no Bun or DOM APIs).
//
// Expressions also read the notes' ```vars (app/markdown/query/vars.ts): a value reads like a
// property and is computed in its own note, once per context; a function runs in its note with
// its arguments. Notes are written by people, so nothing here can run away: a value or function
// that reaches itself is a cycle, chains are capped (MAX_DEPTH), each context has a budget of
// steps (MAX_STEPS) and text a length (MAX_TEXT). What fails gives nothing, as everywhere else.
import {
    checkCalls,
    fieldKey,
    signature,
    type Arithmetic,
    type Definition,
    type Expression,
    type Query,
} from "../query.ts";
import { IMPLEMENTATIONS } from "./implementations.ts";
import { BUILTINS, DAYS, propertyValue, type QueryNote } from "./note.ts";
import { inSource } from "./sources.ts";
import { compareText, isEmpty, items, matches, toNumber, toText, truthy, type Value } from "./values.ts";

/** How many values one context may compute: a page's queries, vars and `= values` together. */
export const MAX_STEPS = 1_000_000;
/** How many values and functions may wait on each other. */
export const MAX_DEPTH = 64;
/** The longest text an expression may build. */
export const MAX_TEXT = 100_000;

/**
 * What a query runs over: the notes it may see (the reader's, in one space), and the note it
 * is in (`this`; never in its own results), if any. Values computed for it are kept with it,
 * so one context serves every query, `= value` and ```vars block of a page.
 */
export interface QueryContext {
    notes: readonly QueryNote[];
    self: QueryNote | null;
}

export interface QueryRow {
    note: QueryNote;
    /** One per column, as text. */
    cells: string[];
}

export interface QueryResult {
    query: Query;
    rows: QueryRow[];
}

/** Why a value could not be computed: a cycle (the same wherever it is asked), or a limit (depends on the asker). */
export class EvaluationFailure extends Error {
    constructor(
        message: string,
        readonly lasting: boolean,
    ) {
        super(message);
    }
}

/** The notes by id and by title (ignoring case: titles are unique in a space), and what evaluating keeps. */
interface Scope {
    byId: ReadonlyMap<string, QueryNote>;
    byTitle: ReadonlyMap<string, QueryNote>;
    self: QueryNote | null;
    /** Values computed, per note object (`this` in the editor's Preview is not the stored note). */
    computed: WeakMap<QueryNote, Map<string, Value | EvaluationFailure>>;
    /** The values and functions being computed, outermost first. */
    stack: { note: QueryNote; definition: Definition }[];
    steps: number;
    /** Calls into other notes that gave nothing because the function is not there as called (`noticesOf`). */
    notices: Set<string>;
}

/**
 * Where an expression reads: `row` for bare names (the row of a query; a definition's own
 * note), `self` for `this` and for bare function calls, `args` inside a function.
 */
interface Env {
    row: QueryNote | null;
    self: QueryNote | null;
    args: ReadonlyMap<string, Value> | null;
}

const scopes = new WeakMap<QueryContext, Scope>();

function scopeOf(context: QueryContext): Scope {
    let scope = scopes.get(context);
    if (!scope) {
        scope = {
            byId: new Map(context.notes.map((note) => [note.id, note])),
            byTitle: new Map(context.notes.map((note) => [note.title.toLowerCase(), note])),
            self: context.self,
            computed: new WeakMap(),
            stack: [],
            steps: MAX_STEPS,
            notices: new Set(),
        };
        scopes.set(context, scope);
    }
    return scope;
}

/** The note a value names: `[[Snik]]` (a label or section is ignored) or plainly `Snik`. */
function noteNamed(value: Value, scope: Scope): QueryNote | null {
    if (typeof value !== "string") return null;
    const link = /\[\[([^\]|#]*)/.exec(value);
    return scope.byTitle.get((link ? link[1]! : value).trim().toLowerCase()) ?? null;
}

/** A field of `note`: what the app knows (`file.`), else a property, else a value its ```vars define. */
function readField(note: QueryNote, name: string, file: boolean, scope: Scope): Value {
    if (file) return BUILTINS[name]?.(note, scope.byId) ?? null;
    const property = propertyValue(note, name);
    if (property !== null || !note.vars) return property;
    const definition = note.vars.get(fieldKey(name));
    return definition && definition.params === null ? varValue(note, definition, scope) : null;
}

/** Runs `compute` as `definition` of `note`, refusing to enter one already being computed, or to go too deep. */
function within(note: QueryNote, definition: Definition, scope: Scope, compute: () => Value): Value {
    const at = scope.stack.findIndex((frame) => frame.note === note && frame.definition === definition);
    if (at !== -1) {
        const names = [...scope.stack.slice(at), { note, definition }].map((frame) =>
            frame.note === note ? frame.definition.name : `${frame.note.title}.${frame.definition.name}`,
        );
        throw new EvaluationFailure(`cycle: ${names.join(" → ")}`, true);
    }
    if (scope.stack.length >= MAX_DEPTH)
        throw new EvaluationFailure(`more than ${MAX_DEPTH} values wait on each other`, false);
    scope.stack.push({ note, definition });
    try {
        return compute();
    } finally {
        scope.stack.pop();
    }
}

/** A value `note` defines, computed in it, once per context (a cycle fails the same way every time). */
function varValue(note: QueryNote, definition: Definition, scope: Scope): Value {
    let known = scope.computed.get(note);
    if (!known) {
        known = new Map();
        scope.computed.set(note, known);
    }
    const found = known.get(definition.key);
    if (found instanceof EvaluationFailure) throw found;
    if (found !== undefined) return found;
    try {
        const value = within(note, definition, scope, () =>
            evaluate(definition.expression, { row: note, self: note, args: null }, scope),
        );
        known.set(definition.key, value);
        return value;
    } catch (error) {
        if (error instanceof EvaluationFailure && error.lasting) known.set(definition.key, error);
        throw error;
    }
}

/** A function `note` defines, run in it with `args`; nothing when it has none of that name, or takes other arguments. */
function callFunction(note: QueryNote, name: string, args: readonly Value[], scope: Scope): Value {
    const definition = note.vars?.get(fieldKey(name));
    if (!definition || definition.params === null) {
        scope.notices.add(`${note.title} has no function "${name}"`);
        return null;
    }
    if (definition.params.length !== args.length) {
        const count = definition.params.length;
        scope.notices.add(
            `${note.title}.${signature(definition)} takes ${count} argument${count === 1 ? "" : "s"}, given ${args.length}`,
        );
        return null;
    }
    const bound = new Map(definition.params.map((param, i) => [fieldKey(param), args[i]!]));
    return within(note, definition, scope, () =>
        evaluate(definition.expression, { row: note, self: note, args: bound }, scope),
    );
}

function arithmetic(op: Arithmetic, left: Value, right: Value): Value {
    const x = toNumber(left);
    const y = toNumber(right);
    if (op === "+") {
        if (x !== null && y !== null) return x + y;
        // Not both numbers: + joins them as text, unless one is missing.
        return isEmpty(left) || isEmpty(right) ? null : toText(left) + toText(right);
    }
    if (x === null || y === null) return null;
    switch (op) {
        case "-":
            return x - y;
        case "*":
            return x * y;
        case "/":
            return y === 0 ? null : x / y;
        case "%":
            return y === 0 ? null : x % y;
    }
}

/** Nothing for text longer than MAX_TEXT: doubling a text in a chain of values would fill the server. */
const bounded = (value: Value): Value => (typeof value === "string" && value.length > MAX_TEXT ? null : value);

/** The notes an expression reaches (`Owner`, `[[Physics]]`), and whether it named a list of them. */
function notesOf(target: Value, scope: Scope): { found: QueryNote[]; list: boolean } {
    return {
        found: items(target)
            .map((item) => noteNamed(item, scope))
            .filter((note) => note !== null),
        list: Array.isArray(target),
    };
}

function evaluate(expression: Expression, env: Env, scope: Scope): Value {
    if (--scope.steps < 0) throw new EvaluationFailure("this takes too long to compute", false);
    switch (expression.kind) {
        case "literal":
            return expression.value;
        case "field": {
            const { of, name, file } = expression;
            if (of.kind === "row") {
                if (!file && env.args) {
                    const arg = env.args.get(fieldKey(name));
                    if (arg !== undefined) return arg;
                }
                return env.row === null ? null : readField(env.row, name, file, scope);
            }
            if (of.kind === "this") return env.self === null ? null : readField(env.self, name, file, scope);
            // Through a link: each note the value names (a list names several).
            const { found, list } = notesOf(evaluate(of.value, env, scope), scope);
            const values = found.map((note) => readField(note, name, file, scope));
            return values.length === 0 ? null : !list ? values[0]! : values;
        }
        case "call":
            return bounded(IMPLEMENTATIONS[expression.name]!(expression.args.map((arg) => evaluate(arg, env, scope))));
        case "apply": {
            const { of, name } = expression;
            const targets =
                of.kind === "value"
                    ? notesOf(evaluate(of.value, env, scope), scope)
                    : { found: env.self === null ? [] : [env.self], list: false };
            const args = expression.args.map((arg) => evaluate(arg, env, scope));
            const values = targets.found.map((note) => callFunction(note, name, args, scope));
            return values.length === 0 ? null : !targets.list ? values[0]! : values;
        }
        case "negate": {
            const n = toNumber(evaluate(expression.operand, env, scope));
            return n === null ? null : -n;
        }
        case "arithmetic":
            return bounded(
                arithmetic(
                    expression.op,
                    evaluate(expression.left, env, scope),
                    evaluate(expression.right, env, scope),
                ),
            );
        case "compare":
            return matches(
                evaluate(expression.left, env, scope),
                expression.op,
                evaluate(expression.right, env, scope),
            );
        case "not":
            return !truthy(evaluate(expression.operand, env, scope));
        case "and":
            return truthy(evaluate(expression.left, env, scope)) && truthy(evaluate(expression.right, env, scope));
        case "or":
            return truthy(evaluate(expression.left, env, scope)) || truthy(evaluate(expression.right, env, scope));
    }
}

/** An expression's value, or what kept it from being computed. */
export type Computed = { ok: true; value: Value } | { ok: false; error: string };

function attempt(compute: () => Value): Computed {
    try {
        return { ok: true, value: compute() };
    } catch (error) {
        if (!(error instanceof EvaluationFailure)) throw error;
        return { ok: false, error: error.message };
    }
}

/** A value, or nothing when it could not be computed: a cell, `where`, `sort`. */
const valueOr = (computed: Computed): Value => (computed.ok ? computed.value : null);

/**
 * `expression` read in the context's note (`this`, which bare names read too): a `= value` in
 * the text. Calls to the note's functions are checked first, so a wrong one is a QueryError.
 */
export function evaluateInNote(expression: Expression, context: QueryContext): Computed {
    checkCalls(expression, context.self?.vars ?? null);
    const scope = scopeOf(context);
    return attempt(() => evaluate(expression, { row: context.self, self: context.self, args: null }, scope));
}

/**
 * `expression` read in the context's note with `args` as variables, which bare names read
 * first (a plot's `x`). Check its calls first with `checkCalls`: this does not, as it runs once
 * per sample.
 */
export function evaluateWith(
    expression: Expression,
    context: QueryContext,
    args: ReadonlyMap<string, Value>,
): Computed {
    const scope = scopeOf(context);
    const bound = new Map([...args].map(([name, value]) => [fieldKey(name), value]));
    return attempt(() => evaluate(expression, { row: context.self, self: context.self, args: bound }, scope));
}

/** A value the context's note (`this`) defines, computed, or why it could not be; nothing without a note. */
export function definedValue(definition: Definition, context: QueryContext): Computed {
    const self = context.self;
    if (self === null) return { ok: true, value: null };
    return attempt(() => varValue(self, definition, scopeOf(context)));
}

/**
 * The calls into other notes that gave nothing in this context so far because the function
 * was missing or given other arguments (`[[Physics]] has no function "dargh"`): wrong, but
 * only known when they run. Saving through the MCP tools reports them.
 */
export const noticesOf = (context: QueryContext): string[] => [...scopeOf(context).notices];

/** A column's value as its cell shows it: `file.createdAt` and the like as days. */
function cell(expression: Expression, value: Value): string {
    if (expression.kind === "field" && expression.file && DAYS.has(expression.name) && typeof value === "string")
        return value.slice(0, 10);
    return toText(value);
}

const TITLE_ORDER: Expression = { kind: "field", of: { kind: "row" }, name: "title", file: true };

/** Every expression of a query: its columns, `where`, `sort`. */
const expressionsOf = (query: Query): Expression[] => [
    ...query.columns.map((column) => column.expression),
    ...(query.where === null ? [] : [query.where]),
    ...query.sort.map((key) => key.expression),
];

/**
 * The query's rows: the notes it selects, in its order, with their cells. Throws a QueryError
 * when it calls a function `this` does not define.
 */
export function execute(query: Query, context: QueryContext): QueryResult {
    for (const expression of expressionsOf(query)) checkCalls(expression, context.self?.vars ?? null);
    const scope = scopeOf(context);
    const value = (expression: Expression, note: QueryNote) =>
        valueOr(attempt(() => evaluate(expression, { row: note, self: context.self, args: null }, scope)));

    const picked = context.notes.filter(
        (note) =>
            note.id !== context.self?.id &&
            (query.from === null || inSource(query.from, note, scope.byId)) &&
            (query.where === null || truthy(value(query.where, note))),
    );

    const keys = query.sort.length > 0 ? query.sort : [{ expression: TITLE_ORDER, descending: false }];
    const sortValues = new Map(picked.map((note) => [note, keys.map((key) => value(key.expression, note))]));
    picked.sort((a, b) => {
        const x = sortValues.get(a)!;
        const y = sortValues.get(b)!;
        for (const [i, key] of keys.entries()) {
            // Notes without a value go last, whichever the direction.
            const missingX = isEmpty(x[i]!);
            const missingY = isEmpty(y[i]!);
            if (missingX || missingY) {
                if (missingX !== missingY) return missingX ? 1 : -1;
                continue;
            }
            const order = compareText(toText(x[i]!), toText(y[i]!));
            if (order !== 0) return key.descending ? -order : order;
        }
        // Ties by title, so the order never depends on the database's.
        return compareText(a.title, b.title);
    });

    const kept = query.limit === null ? picked : picked.slice(0, query.limit);
    return {
        query,
        rows: kept.map((note) => ({
            note,
            cells: query.columns.map((column) => cell(column.expression, value(column.expression, note))),
        })),
    };
}
