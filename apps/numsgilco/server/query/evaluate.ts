// Running a parsed query (app/markdown/query.ts) over a space's notes: which match, in what
// order, and what each field shows. Properties are text: a comparison treats both sides
// as numbers when both look like numbers, as dates when both look like dates, else as
// text ignoring case.
import type { Expression, Operator, Query, Source } from "@/app/markdown/query.ts";
import type { Ulid } from "../ulid.ts";

/** A note as queries see it. */
export interface QueryNote {
    id: Ulid;
    title: string;
    tags: string[];
    properties: { key: string; value: string }[];
    parentId: Ulid | null;
    /** ISO 8601, from the id. */
    created: string;
    updated: string;
    portraitUrl: string | null;
    href: string;
    /** The username of who created it, if they still have an account. */
    owner: string | null;
}

type Value = string | string[] | undefined;

/** Property names match ignoring case, spaces, - and _: `hit-points` is "Hit points". */
const normalize = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "");

/**
 * What the app knows of a note, under `file.` (as in Dataview, whose names work too), by
 * the normalized name after the dot. Every name without `file.` is a property: a note's
 * `Title` property is `Title`, its title `file.title`.
 */
const BUILTINS: Record<string, (note: QueryNote, parents: ReadonlyMap<Ulid, QueryNote>) => Value> = {
    title: (note) => note.title,
    name: (note) => note.title,
    tags: (note) => note.tags,
    createdat: (note) => note.created,
    ctime: (note) => note.created,
    cday: (note) => note.created.slice(0, 10),
    updatedat: (note) => note.updated,
    mtime: (note) => note.updated,
    mday: (note) => note.updated.slice(0, 10),
    parent: (note, byId) => (note.parentId === null ? undefined : byId.get(note.parentId)?.title),
    owner: (note) => note.owner ?? undefined,
};

/** Built-ins shown as days in tables and cards (they hold a time too). */
const DAYS = new Set(["createdat", "ctime", "updatedat", "mtime"]);

/** The built-in's key, for a `file.` name; null for a property's name. */
function builtinKey(name: string): string | null {
    const match = /^\s*file\.(.*)$/i.exec(name);
    return match ? normalize(match[1]!) : null;
}

export function fieldValue(note: QueryNote, name: string, byId: ReadonlyMap<Ulid, QueryNote>): Value {
    const builtin = builtinKey(name);
    if (builtin !== null) return BUILTINS[builtin]?.(note, byId);
    const key = normalize(name);
    return note.properties.find((property) => normalize(property.key) === key)?.value;
}

/** What a field shows in a table or a card: lists joined, dates as days. */
export function displayValue(note: QueryNote, name: string, byId: ReadonlyMap<Ulid, QueryNote>): string {
    const value = fieldValue(note, name, byId);
    if (value === undefined) return "";
    if (Array.isArray(value)) return value.join(", ");
    const key = builtinKey(name);
    return key !== null && DAYS.has(key) ? value.slice(0, 10) : value;
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

/** What a value looks like: a number, a date, or text. */
const kindOf = (value: string) => (NUMBER.test(value.trim()) ? "number" : DATE.test(value.trim()) ? "date" : "text");

/** Orders two values: as numbers, as dates, or as text ignoring case. */
export function compareText(a: string, b: string): number {
    const x = a.trim();
    const y = b.trim();
    if (NUMBER.test(x) && NUMBER.test(y)) return Number(x) - Number(y);
    if (DATE.test(x) && DATE.test(y)) return Date.parse(x) - Date.parse(y);
    return x.toLowerCase().localeCompare(y.toLowerCase());
}

/** `<`, `>` and the like only between values of one kind: "high" is not more than 8. */
const ordered = (a: string, b: string, test: (order: number) => boolean) =>
    kindOf(a) === kindOf(b) && test(compareText(a, b));

/** A tag as written in a query or a note: no #, lowercase. */
const tagKey = (tag: string) => tag.replace(/^#/, "").toLowerCase();

/**
 * SQL's LIKE, ignoring case: `%` any run of characters (none too), `_` exactly one, the
 * rest as written. The whole value must match: "Aerth%" begins with Aerth, "%Aerth" ends.
 */
function isLike(value: string, pattern: string): boolean {
    const body = [...pattern.trim()]
        .map((char) => (char === "%" ? "[\\s\\S]*" : char === "_" ? "[\\s\\S]" : RegExp.escape(char)))
        .join("");
    return new RegExp(`^${body}$`, "iu").test(value.trim());
}

function truthy(value: Value | boolean): boolean {
    if (typeof value === "boolean") return value;
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value.trim() !== "";
}

function evaluate(expression: Expression, note: QueryNote, byId: ReadonlyMap<Ulid, QueryNote>): Value | boolean {
    switch (expression.kind) {
        case "field":
            return fieldValue(note, expression.name, byId);
        case "literal":
            return expression.value;
        case "not":
            return !truthy(evaluate(expression.operand, note, byId));
        case "and":
            return truthy(evaluate(expression.left, note, byId)) && truthy(evaluate(expression.right, note, byId));
        case "or":
            return truthy(evaluate(expression.left, note, byId)) || truthy(evaluate(expression.right, note, byId));
        case "compare": {
            const left = evaluate(expression.left, note, byId);
            const right = evaluate(expression.right, note, byId);
            const l = typeof left === "boolean" ? String(left) : left;
            const r = typeof right === "boolean" ? String(right) : right;
            if (expression.op === "!=") return !matches(l, "=", r);
            return matches(l, expression.op, r);
        }
    }
}

function matches(left: Value, op: Operator, right: Value): boolean {
    if (left === undefined || right === undefined) return false;
    // A list (tags): = and contains ask whether it holds the value, like whether one item matches.
    if (Array.isArray(left)) {
        if (op === "like") return !Array.isArray(right) && left.some((item) => isLike(tagKey(item), right));
        const wanted = Array.isArray(right) ? right : [right];
        if (op === "=" || op === "contains")
            return wanted.every((w) => left.some((item) => tagKey(item) === tagKey(w)));
        return false;
    }
    if (Array.isArray(right)) return false;
    switch (op) {
        case "=":
            return compareText(left, right) === 0;
        case "contains":
            return left.toLowerCase().includes(right.toLowerCase());
        case "like":
            return isLike(left, right);
        case "<":
            return ordered(left, right, (order) => order < 0);
        case "<=":
            return ordered(left, right, (order) => order <= 0);
        case ">":
            return ordered(left, right, (order) => order > 0);
        case ">=":
            return ordered(left, right, (order) => order >= 0);
        case "!=":
            return compareText(left, right) !== 0;
    }
}

/** Whether `note` is inside the note titled `title`, at any depth. */
function isInside(note: QueryNote, title: string, byId: ReadonlyMap<Ulid, QueryNote>): boolean {
    const key = title.toLowerCase();
    let parentId = note.parentId;
    for (let depth = 0; parentId !== null && depth < 200; depth++) {
        const parent = byId.get(parentId);
        if (!parent) return false;
        if (parent.title.toLowerCase() === key) return true;
        parentId = parent.parentId;
    }
    return false;
}

function inSource(source: Source, note: QueryNote, byId: ReadonlyMap<Ulid, QueryNote>): boolean {
    switch (source.kind) {
        case "tag": {
            // Sub-tags too, as in Dataview: #place includes #place/city.
            const wanted = tagKey(source.tag);
            return note.tags.some((tag) => tagKey(tag) === wanted || tagKey(tag).startsWith(`${wanted}/`));
        }
        case "note":
            return isInside(note, source.title, byId);
        case "not":
            return !inSource(source.source, note, byId);
        case "and":
            return inSource(source.left, note, byId) && inSource(source.right, note, byId);
        case "or":
            return inSource(source.left, note, byId) || inSource(source.right, note, byId);
    }
}

/** The notes a query selects, in its order, without `selfId` (a note never lists itself). */
export function select(query: Query, notes: readonly QueryNote[], selfId: Ulid | null): QueryNote[] {
    const byId = new Map(notes.map((note) => [note.id, note]));
    const picked = notes.filter(
        (note) =>
            note.id !== selfId &&
            (query.from === null || inSource(query.from, note, byId)) &&
            (query.where === null || truthy(evaluate(query.where, note, byId))),
    );
    const keys = query.sort.length > 0 ? query.sort : [{ field: "file.title", descending: false }];
    picked.sort((a, b) => {
        for (const key of keys) {
            const x = displayValue(a, key.field, byId);
            const y = displayValue(b, key.field, byId);
            // Notes without the field go last, whichever the direction.
            if (x === "" || y === "") {
                if (x !== y) return x === "" ? 1 : -1;
                continue;
            }
            const order = compareText(
                (fieldValue(a, key.field, byId) ?? "").toString(),
                (fieldValue(b, key.field, byId) ?? "").toString(),
            );
            if (order !== 0) return key.descending ? -order : order;
        }
        // Ties by title, so the order never depends on the database's.
        return compareText(a.title, b.title);
    });
    return query.limit === null ? picked : picked.slice(0, query.limit);
}
