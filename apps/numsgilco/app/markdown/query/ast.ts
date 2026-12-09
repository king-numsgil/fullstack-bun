// What a parsed query is. The parser (parse.ts) builds it; the server (server/query/) runs
// it. Shared code: plain TypeScript, no Bun or DOM APIs.

export type OutputKind = "list" | "table" | "cards" | "bars" | "kanban";
export const OUTPUT_KINDS: readonly OutputKind[] = ["list", "table", "cards", "bars", "kanban"];

export type Source =
    | { kind: "tag"; tag: string }
    | { kind: "note"; title: string }
    | { kind: "not"; source: Source }
    | { kind: "and" | "or"; left: Source; right: Source };

export type Operator = "=" | "!=" | "<" | "<=" | ">" | ">=" | "contains" | "like";
export type Arithmetic = "+" | "-" | "*" | "/" | "%";

/**
 * Whose field a `field` expression reads: the note being looked at (`row`), the note the
 * query is in (`this`), or the note another value names (`owner.faction`: the note `owner`
 * links to).
 */
export type FieldOf = { kind: "row" } | { kind: "this" } | { kind: "value"; value: Expression };

export type Expression =
    | { kind: "literal"; value: string | number | boolean }
    /** A property by name, or with `file`, what the app knows of the note (`file.title`). */
    | { kind: "field"; of: FieldOf; name: string; file: boolean }
    /** A function of the language (functions.ts), by its lowercase name. */
    | { kind: "call"; name: string; args: Expression[] }
    /**
     * A function a note defines in a ```vars block (vars.ts): `drag(v)` is the note the
     * expression is in (`this`), `[[Physics]].drag(v)` or `Owner.drag(v)` the note a value names.
     * `line` and `column` say where it is written, for the mistake when there is no such function.
     */
    | { kind: "apply"; of: FieldOf; name: string; args: Expression[]; line: number; column: number }
    | { kind: "negate"; operand: Expression }
    | { kind: "arithmetic"; op: Arithmetic; left: Expression; right: Expression }
    | { kind: "compare"; op: Operator; left: Expression; right: Expression }
    | { kind: "not"; operand: Expression }
    | { kind: "and" | "or"; left: Expression; right: Expression };

export interface Column {
    expression: Expression;
    /** `as` the label, else the expression as written. */
    label: string;
}

export interface SortKey {
    expression: Expression;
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
        /** What is wrong, without where. */
        readonly detail: string,
        readonly line: number,
        readonly column: number,
    ) {
        super(`Line ${line}, column ${column}: ${detail}`);
    }
}
