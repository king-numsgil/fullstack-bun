// What a query's values are, and how they compare and show. Properties are text: a
// comparison treats both sides as numbers when both look like numbers, as dates when both
// look like dates, else as text ignoring case. Arithmetic reads text that looks like a number
// as that number. A missing value is null.
import type { Operator } from "../query.ts";

export type Value = null | string | number | boolean | readonly Value[];

const NUMBER = /^-?\d+(\.\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

/** What a text looks like: a number, a date, or text. */
export const kindOf = (text: string) =>
    NUMBER.test(text.trim()) ? "number" : DATE.test(text.trim()) ? "date" : "text";

/** A number as a table shows it: no float noise (0.1 + 0.2 is 0.3). */
export const formatNumber = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(12))));

/** A number's text with its unit: after a space (`5 km`), or attached when the unit is a sign (`45°`, `80%`). */
export const withUnit = (text: string, unit: string | null) =>
    unit ? `${text}${/^\p{L}/u.test(unit) ? " " : ""}${unit}` : text;

/** A value as text, as a table shows it: lists joined with ", ", null empty. */
export function toText(value: Value): string {
    if (value === null) return "";
    if (typeof value === "number") return formatNumber(value);
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value === "string") return value;
    return value.map(toText).join(", ");
}

/** A value as a number: a number, or text that looks like one; else null. */
export function toNumber(value: Value): number | null {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string" && NUMBER.test(value.trim())) return Number(value.trim());
    return null;
}

/** Every item of a value, lists opened at any depth. */
export const items = (value: Value): Value[] => (Array.isArray(value) ? value.flatMap(items) : [value]);

/** Missing, empty text, or an empty list. */
export const isEmpty = (value: Value) =>
    value === null ||
    (typeof value === "string" && value.trim() === "") ||
    (Array.isArray(value) && value.length === 0);

/**
 * What a value counts as in `where`, `and`, `or` and `not`: the text "false" (any case) is
 * false, as a toggle writes it and as YAML front matter means it.
 */
export function truthy(value: Value): boolean {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string" && value.trim().toLowerCase() === "false") return false;
    return !isEmpty(value);
}

/** Orders two texts: as numbers, as dates, or as text ignoring case. */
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
export const tagKey = (tag: string) => tag.replace(/^#/, "").toLowerCase();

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

/** A value as comparisons see it: text, a list of texts, or missing. */
function comparable(value: Value): string | string[] | undefined {
    if (value === null) return undefined;
    if (Array.isArray(value))
        return items(value)
            .filter((item) => item !== null)
            .map(toText);
    return toText(value);
}

/** Whether `left op right` holds. A missing value makes every comparison false except `!=`. */
export function matches(leftValue: Value, op: Operator, rightValue: Value): boolean {
    if (op === "!=") return !matches(leftValue, "=", rightValue);
    const left = comparable(leftValue);
    const right = comparable(rightValue);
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
    }
}
