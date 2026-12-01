// Route path patterns: "/todos/:id", and "*" to match the rest of a URL.
// Types derive params and valid hrefs from them.

type NamedParams<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
    ? Name | NamedParams<Rest>
    : P extends `${string}:${infer Name}`
      ? Name
      : never;

/** "/todos/:id/notes/:note" → "id" | "note"; a trailing "*" adds "*". */
export type ParamNames<P extends string> = NamedParams<P> | (P extends `${string}*` ? "*" : never);

export type Params<P extends string> = { [K in ParamNames<P>]: string };

/** Joins a parent and child pattern the way the router does: "/todos" + ":id" → "/todos/:id". */
export type JoinPath<A extends string, B extends string> = B extends ""
    ? A
    : A extends ""
      ? B
      : A extends `${infer Base}/`
        ? `${Base}/${B}`
        : `${A}/${B}`;

/** "/todos/:id" → `/todos/${string}` */
export type PathHref<P extends string> = P extends `${infer Head}:${string}/${infer Rest}`
    ? `${Head}${string}/${PathHref<Rest>}`
    : P extends `${infer Head}:${string}`
      ? `${Head}${string}`
      : P;

/** Any URL a route pattern matches, optionally with a query string or hash. */
export type Href<P extends string> = PathHref<P> | `${PathHref<P>}?${string}` | `${PathHref<P>}#${string}`;

/** Builds a child route's full pattern from its parent's: "/todos" and ":id" give "/todos/:id". */
export function joinPaths(parent: string, child: string): string {
    if (child === "") {
        return parent === "" ? "/" : parent;
    }
    if (parent === "") {
        return child;
    }
    return parent.endsWith("/") ? `${parent}${child}` : `${parent}/${child}`;
}

type Segment = { kind: "static"; value: string } | { kind: "param"; name: string } | { kind: "rest" };

export interface CompiledPath {
    pattern: string;
    segments: Segment[];
    /** Static segments outrank params, which outrank "*": "/todos/new" wins over "/todos/:id". */
    score: number;
}

const split = (path: string) => path.split("/").filter((segment) => segment !== "");
const weight = { static: 3, param: 2, rest: 0 } as const;

/** Parses a pattern once into segments, so matching a URL against it is cheap. */
export function compilePath(pattern: string): CompiledPath {
    const segments = split(pattern).map((part): Segment => {
        if (part === "*") {
            return { kind: "rest" };
        }
        return part.startsWith(":") ? { kind: "param", name: part.slice(1) } : { kind: "static", value: part };
    });
    const score = segments.reduce((sum, segment) => sum + weight[segment.kind], 0);
    return { pattern, segments, score };
}

const decode = (part: string): string | null => {
    try {
        return decodeURIComponent(part);
    } catch {
        return null;
    }
};

/**
 * Checks a URL path against a pattern. Gives back the params when it matches
 * (`{ id: "12" }` for "/todos/12" against "/todos/:id"), or null. Params are
 * URL-decoded, and a trailing slash does not matter.
 */
export function matchPath(path: CompiledPath, pathname: string): Record<string, string> | null {
    const parts = split(pathname);
    const params: Record<string, string> = {};
    for (const [index, segment] of path.segments.entries()) {
        if (segment.kind === "rest") {
            const rest = decode(parts.slice(index).join("/"));
            if (rest === null) {
                return null;
            }
            params["*"] = rest;
            return params;
        }
        const part = parts[index];
        if (part === undefined) {
            return null;
        }
        if (segment.kind === "static") {
            if (segment.value !== part) {
                return null;
            }
            continue;
        }
        const value = decode(part);
        if (value === null) {
            return null;
        }
        params[segment.name] = value;
    }
    return parts.length === path.segments.length ? params : null;
}
