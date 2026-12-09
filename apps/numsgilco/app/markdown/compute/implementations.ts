// What each query function does, by the name in FUNCTIONS (app/markdown/query/functions.ts),
// which also says how many arguments each takes (the parser checks). Functions never throw:
// a value they cannot use (text where a number goes, a missing field) gives null, which shows
// as an empty cell.
import { items, matches, isEmpty, toNumber, toText, truthy, type Value } from "./values.ts";

/** The numbers among the arguments, lists opened. */
const numbers = (args: readonly Value[]) =>
    items(args).flatMap((value) => {
        const n = toNumber(value);
        return n === null ? [] : [n];
    });

/** A number, or null for what is none (NaN, infinities): `sqrt(-1)`, `ln(0)`. */
const finite = (n: number): Value => (Number.isFinite(n) ? n : null);

/** A number function of one argument; null when it is not a number, or gives none. */
const numeric =
    (f: (n: number) => number) =>
    ([x]: readonly Value[]): Value => {
        const n = toNumber(x ?? null);
        return n === null ? null : finite(f(n));
    };

/** A number function of two arguments; null when either is not a number, or it gives none. */
const numeric2 =
    (f: (a: number, b: number) => number) =>
    ([x, y]: readonly Value[]): Value => {
        const a = toNumber(x ?? null);
        const b = toNumber(y ?? null);
        return a === null || b === null ? null : finite(f(a, b));
    };

/** A text function of one argument; null when it is missing. */
const textual =
    (f: (text: string) => Value) =>
    ([x]: readonly Value[]): Value =>
        x === null || x === undefined ? null : f(toText(x));

export const IMPLEMENTATIONS: Record<string, (args: readonly Value[]) => Value> = {
    round([x, digits]) {
        const n = toNumber(x ?? null);
        if (n === null) return null;
        const places = Math.min(10, Math.max(0, Math.trunc(toNumber(digits ?? null) ?? 0)));
        const scale = 10 ** places;
        return Math.round(n * scale) / scale;
    },
    trunc: numeric(Math.trunc),
    floor: numeric(Math.floor),
    ceil: numeric(Math.ceil),
    abs: numeric(Math.abs),
    min: (args) => {
        const list = numbers(args);
        return list.length === 0 ? null : Math.min(...list);
    },
    max: (args) => {
        const list = numbers(args);
        return list.length === 0 ? null : Math.max(...list);
    },
    sum: (args) => numbers(args).reduce((total, n) => total + n, 0),
    average: (args) => {
        const list = numbers(args);
        return list.length === 0 ? null : list.reduce((total, n) => total + n, 0) / list.length;
    },
    number([x]) {
        if (typeof x === "number") return x;
        if (typeof x !== "string") return null;
        const found = /-?\d+(\.\d+)?/.exec(x);
        return found ? Number(found[0]) : null;
    },

    sqrt: numeric(Math.sqrt),
    pow: numeric2((x, y) => x ** y),
    exp: numeric(Math.exp),
    ln: numeric(Math.log),
    log: (args) =>
        args.length < 2 ? numeric(Math.log)(args) : numeric2((x, base) => Math.log(x) / Math.log(base))(args),
    log10: numeric(Math.log10),
    sin: numeric(Math.sin),
    cos: numeric(Math.cos),
    tan: numeric(Math.tan),
    asin: numeric(Math.asin),
    acos: numeric(Math.acos),
    atan: numeric(Math.atan),
    atan2: numeric2(Math.atan2),
    pi: () => Math.PI,

    length([x]) {
        if (x === null || x === undefined) return 0;
        return Array.isArray(x) ? x.length : toText(x).length;
    },
    lower: textual((text) => text.toLowerCase()),
    upper: textual((text) => text.toUpperCase()),
    contains: ([x, part]) => matches(x ?? null, "contains", part ?? null),
    startswith: ([x, prefix]) =>
        x !== null &&
        x !== undefined &&
        toText(x)
            .toLowerCase()
            .startsWith(toText(prefix ?? null).toLowerCase()),
    endswith: ([x, suffix]) =>
        x !== null &&
        x !== undefined &&
        toText(x)
            .toLowerCase()
            .endsWith(toText(suffix ?? null).toLowerCase()),
    replace([x, from, to]) {
        if (x === null || x === undefined) return null;
        const old = toText(from ?? null);
        return old === ""
            ? toText(x)
            : toText(x)
                  .split(old)
                  .join(toText(to ?? null));
    },
    join([x, separator]) {
        if (x === null || x === undefined) return null;
        const between = separator === undefined ? ", " : toText(separator);
        return Array.isArray(x) ? items(x).map(toText).join(between) : toText(x);
    },
    string: ([x]) => toText(x ?? null),

    choice: ([condition, yes, no]) => (truthy(condition ?? null) ? (yes ?? null) : (no ?? null)),
    default: ([x, fallback]) => (isEmpty(x ?? null) ? (fallback ?? null) : (x ?? null)),
};
