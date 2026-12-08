// Running a parsed query (app/markdown/query.ts) over a space's notes: which match, in what
// order, and what each column shows. The result is data (rows of cells), not HTML: outputs.ts
// draws it in a note, and any other caller can show it its own way.
import type { Arithmetic, Expression, Query } from "@/app/markdown/query.ts";
import type { Ulid } from "../ulid.ts";
import { BUILTINS, DAYS, propertyValue, type QueryNote } from "./fields.ts";
import { IMPLEMENTATIONS } from "./functions.ts";
import { inSource } from "./sources.ts";
import { compareText, isEmpty, items, matches, toNumber, toText, truthy, type Value } from "./values.ts";

/**
 * What a query runs over: the notes it may see (the reader's, in one space), and the note it
 * is in (`this`; never in its own results), if any.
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

/** The notes by id and by title (ignoring case: titles are unique in a space). */
interface Scope {
    byId: ReadonlyMap<Ulid, QueryNote>;
    byTitle: ReadonlyMap<string, QueryNote>;
    self: QueryNote | null;
}

/** The note a value names: `[[Snik]]` (a label or section is ignored) or plainly `Snik`. */
function noteNamed(value: Value, scope: Scope): QueryNote | null {
    if (typeof value !== "string") return null;
    const link = /\[\[([^\]|#]*)/.exec(value);
    return scope.byTitle.get((link ? link[1]! : value).trim().toLowerCase()) ?? null;
}

function readField(note: QueryNote, name: string, file: boolean, scope: Scope): Value {
    return file ? (BUILTINS[name]?.(note, scope.byId) ?? null) : propertyValue(note, name);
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

function evaluate(expression: Expression, note: QueryNote, scope: Scope): Value {
    switch (expression.kind) {
        case "literal":
            return expression.value;
        case "field": {
            const { of, name, file } = expression;
            if (of.kind === "row") return readField(note, name, file, scope);
            if (of.kind === "this") return scope.self === null ? null : readField(scope.self, name, file, scope);
            // Through a link: each note the value names (a list names several).
            const target = evaluate(of.value, note, scope);
            const values = items(target)
                .map((item) => noteNamed(item, scope))
                .filter((found) => found !== null)
                .map((found) => readField(found, name, file, scope));
            return values.length === 0 ? null : !Array.isArray(target) ? values[0]! : values;
        }
        case "call":
            return IMPLEMENTATIONS[expression.name]!(expression.args.map((arg) => evaluate(arg, note, scope)));
        case "negate": {
            const n = toNumber(evaluate(expression.operand, note, scope));
            return n === null ? null : -n;
        }
        case "arithmetic":
            return arithmetic(
                expression.op,
                evaluate(expression.left, note, scope),
                evaluate(expression.right, note, scope),
            );
        case "compare":
            return matches(
                evaluate(expression.left, note, scope),
                expression.op,
                evaluate(expression.right, note, scope),
            );
        case "not":
            return !truthy(evaluate(expression.operand, note, scope));
        case "and":
            return truthy(evaluate(expression.left, note, scope)) && truthy(evaluate(expression.right, note, scope));
        case "or":
            return truthy(evaluate(expression.left, note, scope)) || truthy(evaluate(expression.right, note, scope));
    }
}

/** A column's value as its cell shows it: `file.createdAt` and the like as days. */
function cell(expression: Expression, value: Value): string {
    if (expression.kind === "field" && expression.file && DAYS.has(expression.name) && typeof value === "string")
        return value.slice(0, 10);
    return toText(value);
}

const TITLE_ORDER: Expression = { kind: "field", of: { kind: "row" }, name: "title", file: true };

/** The query's rows: the notes it selects, in its order, with their cells. */
export function execute(query: Query, context: QueryContext): QueryResult {
    const scope: Scope = {
        byId: new Map(context.notes.map((note) => [note.id, note])),
        byTitle: new Map(context.notes.map((note) => [note.title.toLowerCase(), note])),
        self: context.self,
    };
    const picked = context.notes.filter(
        (note) =>
            note.id !== context.self?.id &&
            (query.from === null || inSource(query.from, note, scope.byId)) &&
            (query.where === null || truthy(evaluate(query.where, note, scope))),
    );

    const keys = query.sort.length > 0 ? query.sort : [{ expression: TITLE_ORDER, descending: false }];
    const sortValues = new Map(picked.map((note) => [note, keys.map((key) => evaluate(key.expression, note, scope))]));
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
            cells: query.columns.map((column) => cell(column.expression, evaluate(column.expression, note, scope))),
        })),
    };
}
