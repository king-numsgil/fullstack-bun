import { Dynamic } from "@solidjs/web";
import {
    createContext,
    createMemo,
    createRoot,
    createSignal,
    Errored,
    Loading,
    onCleanup,
    Show,
    untrack,
    useContext,
    type Accessor,
    type Component,
    type Element as SolidElement,
} from "solid-js";
import { compilePath, joinPaths, matchPath, type Href, type JoinPath, type Params } from "./paths.ts";

export type { Href, Params } from "./paths.ts";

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
            if (definition.page) {
                // First, so that it wins a tie against a "*" child at the same URL.
                out.push({ chain, path: compilePath(pattern), order: out.length });
            }
            flatten(definition.children, pattern, chain, out);
        } else {
            out.push({ chain, path: compilePath(pattern), order: out.length });
        }
    }
    return out;
}

/** Starts downloading a route's code; true if it is lazy (made with lazy()), false otherwise. */
function preloadComponent(definition: AnyRoute): boolean {
    const component = definition.component;
    if ("preload" in component && typeof component.preload === "function") {
        void component.preload();
        return true;
    }
    return false;
}

function policyOf(definition: AnyRoute): PreloadPolicy {
    return definition.preload ?? (definition.children && definition.children.length > 0 ? "eager" : "intent");
}

function eachRoute(routes: readonly AnyRoute[], visit: (definition: AnyRoute) => void): void {
    for (const definition of routes) {
        visit(definition);
        eachRoute(definition.children ?? [], visit);
    }
}

/** Runs `task` once the page has finished loading and the browser has a quiet moment. */
function whenIdle(task: () => void): void {
    const schedule = () =>
        "requestIdleCallback" in window ? window.requestIdleCallback(() => task()) : setTimeout(task, 200);
    if (document.readyState === "complete") {
        schedule();
    } else {
        window.addEventListener("load", schedule, { once: true });
    }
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
    /** Whether a child route is matched at this depth. */
    filled: Accessor<boolean>;
}

const OutletContext = createContext<OutletState | null>(null);

/**
 * Where a route renders its matched child route. `fallback` shows while the
 * child's chunk or data loads, keeping the route itself on screen. `empty` shows
 * when no child is matched, which happens on a `page: true` route's own URL
 * (/spells, with /spells/:id as its child).
 */
export function Outlet(props: { fallback?: SolidElement; empty?: SolidElement }) {
    const outlet = useContext(OutletContext);
    if (!outlet) {
        return null;
    }
    const Next = outlet.Level;
    return (
        <Show when={outlet.filled()} fallback={props.empty}>
            <Loading fallback={props.fallback}>
                <Next depth={outlet.depth} />
            </Loading>
        </Show>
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
     * Starts downloading every lazy route of the chain `pathname` matches, all at once.
     * Without it, a nested layout's child is only discovered once the layout's own code
     * has arrived and rendered: one network round trip per level.
     */
    function preloadChain(pathname: string): void {
        for (const definition of resolve(pathname)?.branch.chain ?? []) {
            preloadComponent(definition);
        }
    }

    const [current, setCurrent] = createSignal(readLocation());
    const goTo = (next: CurrentLocation) => {
        preloadChain(next.pathname);
        setCurrent(next);
    };
    window.addEventListener("popstate", () => goTo(readLocation()));

    preloadChain(location.pathname);
    whenIdle(() => eachRoute(routes, (definition) => policyOf(definition) === "eager" && preloadComponent(definition)));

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
        goTo(readLocation());
        if (!navigateOptions.replace) {
            window.scrollTo(0, 0);
        }
    }

    /**
     * Downloads the code of the routes `href` leads to, skipping those whose policy is
     * "none". Links call it on hover and focus; call it yourself for likely next steps.
     */
    function preload(href: string): void {
        for (const definition of resolve(new URL(href, location.href).pathname)?.branch.chain ?? []) {
            if (policyOf(definition) !== "none") {
                preloadComponent(definition);
            }
        }
    }

    /** Renders whatever the current URL matches. Mount it once, at the root of the app. */
    function Router() {
        const matched = createMemo(() => resolve(current().pathname));
        const chain = createMemo(() => matched()?.branch.chain ?? null);
        const params = createMemo(() => matched()?.params ?? {});
        const NotFound = options.notFound;

        // Loader results per route, each in its own root: started when the route joins
        // the matched chain, disposed when it leaves (or on retry).
        const loaded = new Map<AnyRoute, { data: unknown; dispose: () => void }>();
        function dataFor(definition: AnyRoute): unknown {
            let entry = loaded.get(definition);
            if (!entry) {
                const load = definition.load as ErasedLoad | undefined;
                entry = createRoot((dispose) => ({ data: load?.({ params }), dispose }));
                loaded.set(definition, entry);
            }
            return entry.data;
        }
        function unload(definition: AnyRoute): void {
            loaded.get(definition)?.dispose();
            loaded.delete(definition);
        }
        // Starts the loaders of the whole chain at once, as soon as the URL matches.
        const loaders = createMemo(() => {
            const active = chain() ?? [];
            untrack(() => {
                for (const definition of [...loaded.keys()]) {
                    if (!active.includes(definition)) {
                        unload(definition);
                    }
                }
                for (const definition of active) {
                    dataFor(definition);
                }
            });
            return active;
        });
        onCleanup(() => {
            for (const definition of [...loaded.keys()]) {
                unload(definition);
            }
        });

        /** Renders the route at `depth` of the matched chain; its <Outlet /> renders depth + 1. */
        function Level(props: { depth: number }) {
            // The same route object while it stays matched, so this level only re-runs
            // when its own route changes, not when a deeper one does. Reading `loaders`
            // here starts the whole chain's loaders first; since this memo's value only
            // changes with this level's route, other levels are not disturbed.
            const definition = createMemo(() => {
                loaders();
                return chain()?.[props.depth] ?? null;
            });
            const [attempt, setAttempt] = createSignal(0);
            const view = createMemo(() => {
                attempt();
                const active = definition();
                if (!active) {
                    return null;
                }
                return {
                    component: active.component as ErasedComponent,
                    error: active.error ?? options.error ?? DefaultError,
                    data: untrack(() => dataFor(active)),
                };
            });
            const retry = () => {
                const active = untrack(definition);
                if (active) {
                    unload(active);
                }
                setAttempt((n) => n + 1);
            };
            const fallback = () => (props.depth === 0 && NotFound ? <NotFound pathname={current().pathname} /> : null);

            return (
                <Show when={view()} keyed fallback={fallback()}>
                    {(active) => {
                        const Fallback = active.error;
                        return (
                            // Retrying drops the loader's result and bumps `attempt`: a fresh
                            // view, so the loader runs again.
                            <Errored fallback={(error) => <Fallback error={error()} retry={retry} />}>
                                <OutletContext
                                    value={{
                                        depth: props.depth + 1,
                                        Level,
                                        filled: () => !!chain()?.[props.depth + 1],
                                    }}
                                >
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
