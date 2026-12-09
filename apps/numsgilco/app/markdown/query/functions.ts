// The functions a query can call, by name: how many arguments each takes (the parser checks)
// and what it does (the editor's completion shows it). compute/implementations.ts runs them
// (tests/query.test.ts keeps the two lists equal); docs/queries.md lists them for the user.

export interface FunctionSpec {
    /** The fewest and most arguments; `Infinity` for any number. */
    min: number;
    max: number;
    /** How it is called, for completion: `round(x, digits)`. */
    signature: string;
    summary: string;
}

const spec = (min: number, max: number, signature: string, summary: string): FunctionSpec => ({
    min,
    max,
    signature,
    summary,
});

export const FUNCTIONS: Readonly<Record<string, FunctionSpec>> = {
    // Numbers.
    round: spec(1, 2, "round(x, digits)", "rounded, to `digits` after the point (0 by default)"),
    trunc: spec(1, 1, "trunc(x)", "the whole part"),
    floor: spec(1, 1, "floor(x)", "rounded down"),
    ceil: spec(1, 1, "ceil(x)", "rounded up"),
    abs: spec(1, 1, "abs(x)", "without its sign"),
    min: spec(1, Infinity, "min(a, b, ...)", "the smallest number (lists count item by item)"),
    max: spec(1, Infinity, "max(a, b, ...)", "the largest number (lists count item by item)"),
    sum: spec(1, Infinity, "sum(a, b, ...)", "the numbers added up (lists count item by item)"),
    average: spec(1, Infinity, "average(a, b, ...)", "the mean of the numbers (lists count item by item)"),
    number: spec(1, 1, "number(x)", 'the first number in a text: number("18 years") is 18'),
    // Maths. Angles are in radians.
    sqrt: spec(1, 1, "sqrt(x)", "the square root"),
    pow: spec(2, 2, "pow(x, y)", "x to the power y"),
    exp: spec(1, 1, "exp(x)", "e to the power x"),
    ln: spec(1, 1, "ln(x)", "the natural logarithm"),
    log: spec(1, 2, "log(x, base)", "the logarithm in base (e by default)"),
    log10: spec(1, 1, "log10(x)", "the base-10 logarithm"),
    sin: spec(1, 1, "sin(x)", "the sine of an angle in radians"),
    cos: spec(1, 1, "cos(x)", "the cosine of an angle in radians"),
    tan: spec(1, 1, "tan(x)", "the tangent of an angle in radians"),
    asin: spec(1, 1, "asin(x)", "the angle whose sine is x, in radians"),
    acos: spec(1, 1, "acos(x)", "the angle whose cosine is x, in radians"),
    atan: spec(1, 1, "atan(x)", "the angle whose tangent is x, in radians"),
    atan2: spec(2, 2, "atan2(y, x)", "the angle of the point (x, y), in radians"),
    pi: spec(0, 0, "pi()", "π, 3.14159..."),
    // Text and lists.
    length: spec(1, 1, "length(x)", "how many items in a list, characters in a text"),
    lower: spec(1, 1, "lower(text)", "in lowercase"),
    upper: spec(1, 1, "upper(text)", "in uppercase"),
    contains: spec(2, 2, "contains(x, part)", "whether the text holds part, or the list holds the item"),
    startswith: spec(2, 2, "startswith(text, prefix)", "whether the text begins with prefix (ignoring case)"),
    endswith: spec(2, 2, "endswith(text, suffix)", "whether the text ends with suffix (ignoring case)"),
    replace: spec(3, 3, "replace(text, old, new)", "every old replaced by new (as written, case counts)"),
    join: spec(1, 2, "join(list, separator)", 'the items as one text, separated by ", " by default'),
    string: spec(1, 1, "string(x)", "as text, as a table would show it"),
    // Choices.
    choice: spec(3, 3, "choice(condition, yes, no)", "yes when the condition holds, else no"),
    default: spec(2, 2, "default(x, fallback)", "fallback when x is missing or empty"),
};

/** The function called `name` (ignoring case), if there is one. */
export const functionNamed = (name: string): FunctionSpec | undefined =>
    Object.hasOwn(FUNCTIONS, name.toLowerCase()) ? FUNCTIONS[name.toLowerCase()] : undefined;
