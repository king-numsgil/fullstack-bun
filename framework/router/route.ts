// Declaring routes: route(), the props and loader arguments it checks, and the
// types that turn a route tree into the hrefs it can match.
import type { Accessor, Component } from "solid-js";
import type { JoinPath, Params } from "./paths.ts";

/**
 * Props every route component receives. `P` is the route's whole URL pattern, parent
 * segments included: `RouteProps<"/todos/:id">`. With file-based routes, it is checked
 * against the route's folder, so a param the URL does not have is a type error.
 */
export interface RouteProps<P extends string, D = undefined> {
    /** Every param of the URL, parents' included. Updates in place when navigating within the same route. */
    params: Params<P>;
    /** Whatever the route's `load` returned (for example a live query). */
    data: D;
}

/** Props of an error component: the error, and a retry that re-runs the route's loader. */
export interface ErrorProps {
    error: unknown;
    retry: () => void;
}

/**
 * When a lazy route's code is downloaded ahead of a visit:
 * - "eager": once the current page has loaded, while the browser is idle.
 * - "intent": when a link to it is hovered or focused.
 * - "none": only when it is actually visited.
 * Defaults: "eager" for routes with children (many pages need them), "intent" for the others.
 * Whatever the policy, a route being visited loads its whole chain at once.
 */
export type PreloadPolicy = "eager" | "intent" | "none";

/**
 * What a route's `load` receives, for its whole URL pattern (`LoadArgs<"/todos/:id">`).
 * `params` is a signal: read it inside the queries it starts.
 */
export interface LoadArgs<P extends string> {
    params: Accessor<Params<P>>;
}

/** A route with its own types erased, as the router stores it. */
export interface AnyRoute {
    path: string;
    component: Component<never>;
    load?: (context: never) => unknown;
    error?: Component<ErrorProps>;
    preload?: PreloadPolicy;
    page?: boolean;
    children?: readonly AnyRoute[];
}

export interface RouteDefinition<
    P extends string,
    D,
    C extends readonly AnyRoute[],
    Page extends boolean = boolean,
    Full extends string = P,
> {
    /** Relative to the parent route: "todos" under "/" is "/todos", "" is the parent's own URL. */
    path: P;
    /**
     * Type-only: the whole URL pattern, parents included ("/todos/:id"), which the
     * component's and loader's params are checked against. The route generator fills
     * it in; without it, only this route's own `path` is known.
     */
    fullPath?: Full;
    /** For a route with children, it renders the matched child with <Outlet />. */
    component: Component<RouteProps<NoInfer<Full>, D>>;
    /**
     * Fetches the route's data. It starts as soon as the URL matches, for every route
     * of the chain at once and while their code downloads, instead of waiting for each
     * layout to render. It runs in its own owner, disposed when the route is left, so
     * live queries started here stop listening then.
     */
    load?: (context: LoadArgs<NoInfer<Full>>) => D;
    /** Rendered instead of this route (its layouts above stay) when it throws or its data fails. */
    error?: Component<ErrorProps>;
    /** When to download this route's code ahead of a visit; see PreloadPolicy. */
    preload?: PreloadPolicy;
    /**
     * For a route with children. Without it, the route is a layout: it only matches
     * through one of its children, which replace each other in its outlet. With
     * `page: true`, it is a page of its own that also matches its own URL, with an
     * empty outlet; its children render inside it while it stays on screen (a modal
     * over a list, a detail pane next to it).
     */
    page?: Page;
    children?: C;
}

/**
 * Declares a route, checking its component against its path's params and its loader's data.
 * NoInfer on the return type: written inline inside a parent's `children`, the call is
 * contextually typed as AnyRoute, and TypeScript would otherwise infer a leaf's C from
 * that (readonly AnyRoute[]) instead of defaulting to [], erasing every path below.
 */
export function route<
    const P extends string,
    D = undefined,
    const C extends readonly AnyRoute[] = [],
    const Page extends boolean = false,
    const Full extends string = P,
>(
    definition: RouteDefinition<P, D, C, Page, Full>,
): RouteDefinition<NoInfer<P>, NoInfer<D>, NoInfer<C>, NoInfer<Page>, NoInfer<Full>> {
    return definition;
}

/** Remaining nesting depth for RoutePaths: without a bound, the generic AnyRoute recurses forever. */
type Deeper = [never, 0, 1, 2, 3, 4, 5, 6, 7];

/** The route's own path if it matches by itself despite having children (`page: true`). */
type OwnPath<T, P extends string> = T extends { page?: infer Page }
    ? [Exclude<Page, undefined>] extends [true]
        ? P
        : never
    : never;

/** Every full path a route tree can match: "/" + "todos" + ":id" → "/todos/:id". Up to 8 levels deep. */
export type RoutePaths<T, Depth extends number = 8> = [Depth] extends [never]
    ? never
    : T extends { path: infer P extends string; children?: infer C }
      ? NonNullable<C> extends readonly []
          ? P
          : NonNullable<C> extends readonly (infer Child)[]
            ? JoinPath<P, RoutePaths<Child, Deeper[Depth]>> | OwnPath<T, P>
            : P
      : never;
