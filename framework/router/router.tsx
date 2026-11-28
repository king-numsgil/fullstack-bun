import { Dynamic } from "@solidjs/web";
import {
    createContext,
    createMemo,
    createSignal,
    Errored,
    Loading,
    Show,
    untrack,
    useContext,
    type Accessor,
    type Component,
    type Element as SolidElement,
} from "solid-js";
import { compilePath, joinPaths, matchPath, type Href, type JoinPath, type Params } from "./paths.ts";

export type { Href, Params } from "./paths.ts";

/** Props every route component receives. */
export interface RouteProps<P extends string, D = undefined> {
    /**
     * Typed from this route's own pattern; at runtime it also holds the params of
     * parent routes. Updates in place when navigating within the same route.
     */
    params: Params<P>;
    /** Whatever the route's `load` returned (for example a live query). */
    data: D;
}

/** Props of an error component: the error, and a retry that re-runs the route's loader. */
export interface ErrorProps {
    error: unknown;
    retry: () => void;
}

/** A route with its own types erased, as the router stores it. */
export interface AnyRoute {
    path: string;
    component: Component<never>;
    load?: (context: never) => unknown;
    error?: Component<ErrorProps>;
    children?: readonly AnyRoute[];
}

export interface RouteDefinition<P extends string, D, C extends readonly AnyRoute[]> {
    /** Relative to the parent route: "todos" under "/" is "/todos", "" is the parent's own URL. */
    path: P;
    /** For a route with children, the layout: it renders the matched child with <Outlet />. */
    component: Component<RouteProps<P, D>>;
    /**
     * Runs when the route becomes active, alongside loading its (lazy) component,
     * inside an owner that is disposed when the route is left. `params` is reactive.
     */
    load?: (context: { params: Accessor<Params<P>> }) => D;
    /** Rendered instead of this route (its layouts above stay) when it throws or its data fails. */
    error?: Component<ErrorProps>;
    /** A route with children only matches through one of them. */
    children?: C;
}

/**
 * Declares a route, checking its component against its path's params and its loader's data.
 * NoInfer on the return type: written inline inside a parent's `children`, the call is
 * contextually typed as AnyRoute, and TypeScript would otherwise infer a leaf's C from
 * that (readonly AnyRoute[]) instead of defaulting to [], erasing every path below.
 */
export function route<const P extends string, D = undefined, const C extends readonly AnyRoute[] = []>(
    definition: RouteDefinition<P, D, C>,
): RouteDefinition<NoInfer<P>, NoInfer<D>, NoInfer<C>> {
    return definition;
}

/** Remaining nesting depth for RoutePaths: without a bound, the generic AnyRoute recurses forever. */
type Deeper = [never, 0, 1, 2, 3, 4, 5, 6, 7];

/** Every full path a route tree can match: "/" + "todos" + ":id" → "/todos/:id". Up to 8 levels deep. */
export type RoutePaths<T, Depth extends number = 8> = [Depth] extends [never]
    ? never
    : T extends { path: infer P extends string; children?: infer C }
      ? NonNullable<C> extends readonly []
          ? P
          : NonNullable<C> extends readonly (infer Child)[]
            ? JoinPath<P, RoutePaths<Child, Deeper[Depth]>>
            : P
      : never;

type ErasedComponent = Component<{ params: Record<string, string>; data: unknown }>;
type ErasedLoad = (context: { params: Accessor<Record<string, string>> }) => unknown;

export interface RouterOptions {
    /** Rendered when no route matches at all. A "*" route renders inside its layouts instead. */
    notFound?: Component<{ pathname: string }>;
    /** Error component for routes without their own `error`. */
    error?: Component<ErrorProps>;
}

interface Branch {
    /** Root layout first, matched page last. */
    chain: AnyRoute[];
    path: ReturnType<typeof compilePath>;
    order: number;
}

function flatten(routes: readonly AnyRoute[], parentPattern = "", parentChain: AnyRoute[] = [], out: Branch[] = []) {
    for (const definition of routes) {
        const pattern = joinPaths(parentPattern, definition.path);
        const chain = [...parentChain, definition];
        if (definition.children && definition.children.length > 0) {
            flatten(definition.children, pattern, chain, out);
        } else {
            out.push({ chain, path: compilePath(pattern), order: out.length });
        }
    }
    return out;
}

function DefaultError(props: ErrorProps) {
    const message = () => (props.error instanceof Error ? props.error.message : String(props.error));
    return (
        <div id="route-error" role="alert">
            <p>Something went wrong: {message()}</p>
            <button onClick={() => props.retry()}>Retry</button>
        </div>
    );
}

interface OutletState {
    depth: number;
    Level: Component<{ depth: number }>;
}

const OutletContext = createContext<OutletState | null>(null);

/**
 * Where a layout renders its matched child route. `fallback` shows while the
 * child's chunk or data loads, keeping the layout itself on screen.
 */
export function Outlet(props: { fallback?: SolidElement }) {
    const outlet = useContext(OutletContext);
    if (!outlet) {
        return null;
    }
    const Next = outlet.Level;
    return (
        <Loading fallback={props.fallback}>
            <Next depth={outlet.depth} />
        </Loading>
    );
}

interface CurrentLocation {
    pathname: string;
    search: string;
    hash: string;
}

const readLocation = (): CurrentLocation => ({
    pathname: location.pathname,
    search: location.search,
    hash: location.hash,
});

/**
 * Creates the app's router from a tree of `route()`s, and gives back what pages use:
 * - `Router`: render it once, as the app's root. It shows the matched chain of
 *   layouts and the page, each with its own error boundary.
 * - `Link`: an `<a>` that navigates without reloading the page.
 * - `navigate(href)`: the same, from code.
 * - `preload(href)`: download a route's chunks ahead of time (links do it on hover).
 * - `location`: the current URL as a signal.
 *
 * Hrefs are checked against your routes when you type-check: `navigate("/todos/12")`
 * compiles, `navigate("/todoz")` does not.
 *
 * Matching: a static segment beats a param, which beats "*", whatever the order
 * of declaration. While navigating, layouts that stay matched stay mounted (with their
 * state and loaders); only the routes that changed are swapped.
 *
 * @example
 * export const { Router, Link, navigate } = createRouter([
 *     route({ path: "/", component: Layout, children: [
 *         route({ path: "", component: Home }),
 *         route({ path: "todos/:id", component: lazy(() => import("./pages/Todo.tsx")) }),
 *     ] }),
 * ]);
 */
export function createRouter<const R extends readonly AnyRoute[]>(routes: R, options: RouterOptions = {}) {
    // Catch-all routes are not link targets: they would make every string a valid href.
    type AppHref = Href<Exclude<RoutePaths<R[number]>, `${string}*${string}`>>;

    const branches = flatten(routes).sort((a, b) => b.path.score - a.path.score || a.order - b.order);

    const [current, setCurrent] = createSignal(readLocation());
    window.addEventListener("popstate", () => setCurrent(readLocation()));

    function resolve(pathname: string) {
        for (const branch of branches) {
            const params = matchPath(branch.path, pathname);
            if (params) {
                return { branch, params };
            }
        }
        return null;
    }

    /**
     * Goes to `href` without reloading the page, adding a browser history entry (or
     * replacing the current one with `{ replace: true }`) and scrolling to the top.
     * A URL on another site is opened normally.
     */
    function navigate(href: AppHref, navigateOptions: { replace?: boolean } = {}): void {
        const url = new URL(href, location.href);
        if (url.origin !== location.origin) {
            location.assign(url);
            return;
        }
        history[navigateOptions.replace ? "replaceState" : "pushState"](null, "", url);
        setCurrent(readLocation());
        if (!navigateOptions.replace) {
            window.scrollTo(0, 0);
        }
    }

    /** Starts downloading the chunks of every lazy route on the way to `href`, e.g. on hover. */
    function preload(href: string): void {
        for (const definition of resolve(new URL(href, location.href).pathname)?.branch.chain ?? []) {
            const component = definition.component;
            // Components made with lazy() carry a preload(); plain components do not.
            if ("preload" in component && typeof component.preload === "function") {
                void component.preload();
            }
        }
    }

    /** Renders whatever the current URL matches. Mount it once, at the root of the app. */
    function Router() {
        const matched = createMemo(() => resolve(current().pathname));
        const chain = createMemo(() => matched()?.branch.chain ?? null);
        const params = createMemo(() => matched()?.params ?? {});
        const NotFound = options.notFound;

        /** Renders the route at `depth` of the matched chain; its <Outlet /> renders depth + 1. */
        function Level(props: { depth: number }) {
            // The same route object while it stays matched, so this level (and its loader)
            // only re-runs when its own route changes, not when a deeper one does.
            const definition = createMemo(() => chain()?.[props.depth] ?? null);
            const [attempt, setAttempt] = createSignal(0);
            const view = createMemo(() => {
                attempt();
                const active = definition();
                if (!active) {
                    return null;
                }
                const load = active.load as ErasedLoad | undefined;
                return {
                    component: active.component as ErasedComponent,
                    error: active.error ?? options.error ?? DefaultError,
                    data: untrack(() => load?.({ params })),
                };
            });
            const fallback = () => (props.depth === 0 && NotFound ? <NotFound pathname={current().pathname} /> : null);

            return (
                <Show when={view()} keyed fallback={fallback()}>
                    {(active) => {
                        const Fallback = active.error;
                        return (
                            // Retrying bumps `attempt`: a fresh view, so the loader runs again.
                            <Errored
                                fallback={(error) => (
                                    <Fallback error={error()} retry={() => setAttempt((n) => n + 1)} />
                                )}
                            >
                                <OutletContext value={{ depth: props.depth + 1, Level }}>
                                    <Dynamic component={active.component} params={params()} data={active.data} />
                                </OutletContext>
                            </Errored>
                        );
                    }}
                </Show>
            );
        }

        return <Level depth={0} />;
    }

    /**
     * A link to a route. A plain click navigates in place; ctrl/cmd/shift-click and
     * middle-click still open a new tab or window, as with any link. It carries
     * `aria-current="page"` while its page is shown (handy for styling the active
     * link), and starts downloading the target's code on hover or focus.
     */
    function Link(props: { href: AppHref; class?: string; children?: SolidElement }) {
        const isCurrent = () => new URL(props.href, location.href).pathname === current().pathname;

        function onClick(event: MouseEvent) {
            const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
            if (!plain || event.defaultPrevented) {
                return;
            }
            event.preventDefault();
            navigate(props.href);
        }

        return (
            <a
                href={props.href}
                class={props.class}
                aria-current={isCurrent() ? "page" : undefined}
                onClick={onClick}
                onMouseEnter={() => preload(props.href)}
                onFocus={() => preload(props.href)}
            >
                {props.children}
            </a>
        );
    }

    return { Router, Link, navigate, preload, location: current };
}
