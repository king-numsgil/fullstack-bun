// The router: matches the URL against the route tree and renders the matched chain.
import { Dynamic } from "@solidjs/web";
import {
    createMemo,
    createRoot,
    createSignal,
    Errored,
    getOwner,
    onCleanup,
    runWithOwner,
    Show,
    untrack,
    type Accessor,
    type Component,
    type Element as SolidElement,
} from "solid-js";
import { DefaultError, OutletContext } from "./outlet.tsx";
import { compilePath, joinPaths, matchPath, type Href } from "./paths.ts";
import { eachRoute, policyOf, preloadComponent, whenIdle } from "./preload.ts";
import { createScrollKeeper } from "./scroll.ts";
import type { AnyRoute, ErrorProps, RoutePaths } from "./route.ts";

// Everything pages and the generated route tree use comes from this file.
export type { Href, Params } from "./paths.ts";
export { Outlet } from "./outlet.tsx";
export {
    route,
    type AnyRoute,
    type ErrorProps,
    type LoadArgs,
    type PreloadPolicy,
    type RouteDefinition,
    type RoutePaths,
    type RouteProps,
} from "./route.ts";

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
 * - `beforeLeave(allow)`: let a page refuse to be left (unsaved changes).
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
    const scroll = createScrollKeeper();

    /** Pages that may refuse to be left (`beforeLeave`), asked in order. */
    const leaveChecks = new Set<() => boolean>();
    const mayLeave = () => [...leaveChecks].every((allow) => allow());

    window.addEventListener("popstate", (event) => {
        if (!mayLeave()) {
            // The browser has already moved: put the page being kept back on top. The entry
            // left behind stays in the history (Back then Forward reaches it again).
            const kept = untrack(current);
            history.pushState(scroll.newEntry(), "", kept.pathname + kept.search + kept.hash);
            return;
        }
        // The window still shows the page being left: popstate fires before rendering.
        scroll.leave();
        goTo(readLocation());
        scroll.returned(event.state);
    });

    preloadChain(location.pathname);
    whenIdle(() => eachRoute(routes, (definition) => policyOf(definition) === "eager" && preloadComponent(definition)));

    /**
     * Goes to `href` without reloading the page, adding a browser history entry (or
     * replacing the current one with `{ replace: true }`, which keeps its scroll position).
     * A new entry starts at the top; Back and Forward return to where each entry was
     * scrolled (`scroll.ts`). A URL on another site is opened normally.
     */
    function navigate(href: AppHref, navigateOptions: { replace?: boolean } = {}): void {
        const url = new URL(href, location.href);
        if (!mayLeave()) {
            return;
        }
        if (url.origin !== location.origin) {
            location.assign(url);
            return;
        }
        if (navigateOptions.replace) {
            history.replaceState(scroll.sameEntry(), "", url);
            goTo(readLocation());
            return;
        }
        scroll.leave();
        const state = scroll.newEntry();
        history.pushState(state, "", url);
        goTo(readLocation());
        scroll.entered(state);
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

    /**
     * Lets the calling component refuse to be left, while it is mounted: before any
     * navigation (a link, `navigate`, Back and Forward), `allow` is called, and returning
     * false cancels it. Ask the reader there (`confirm`) when something would be lost. Closing
     * or reloading the tab is the browser's: use a `beforeunload` listener for that. To leave
     * on purpose (after saving), make `allow` return true first.
     */
    function beforeLeave(allow: () => boolean): void {
        leaveChecks.add(allow);
        onCleanup(() => leaveChecks.delete(allow));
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
        // The roots hang off the router itself. Created under the memo that asks for them,
        // they would belong to that memo's current run, and its next run (any navigation)
        // would dispose them: a parent route's live query would stop listening while its
        // page still shows the last data.
        const owner = getOwner();
        function dataFor(definition: AnyRoute): unknown {
            let entry = loaded.get(definition);
            if (!entry) {
                const load = definition.load as ErasedLoad | undefined;
                entry = runWithOwner(owner, () => createRoot((dispose) => ({ data: load?.({ params }), dispose })));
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
     * link), and starts downloading the target's code on hover or focus. `current` overrides
     * when it counts as shown (a space's link while one of its notes is open).
     */
    function Link(props: {
        href: AppHref;
        class?: string;
        id?: string;
        title?: string;
        "aria-label"?: string;
        current?: boolean;
        children?: SolidElement;
    }) {
        const isCurrent = () => props.current ?? new URL(props.href, location.href).pathname === current().pathname;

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
                id={props.id}
                title={props.title}
                aria-label={props["aria-label"]}
                aria-current={isCurrent() ? "page" : undefined}
                onClick={onClick}
                onMouseEnter={() => preload(props.href)}
                onFocus={() => preload(props.href)}
            >
                {props.children}
            </a>
        );
    }

    return { Router, Link, navigate, preload, beforeLeave, location: current };
}
