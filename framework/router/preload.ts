// Downloading lazy routes' code ahead of a visit.
import type { AnyRoute, PreloadPolicy } from "./route.ts";

/** Starts downloading a route's code; true if it is lazy (made with lazy()), false otherwise. */
export function preloadComponent(definition: AnyRoute): boolean {
    const component = definition.component;
    if ("preload" in component && typeof component.preload === "function") {
        void component.preload();
        return true;
    }
    return false;
}

export function policyOf(definition: AnyRoute): PreloadPolicy {
    return definition.preload ?? (definition.children && definition.children.length > 0 ? "eager" : "intent");
}

export function eachRoute(routes: readonly AnyRoute[], visit: (definition: AnyRoute) => void): void {
    for (const definition of routes) {
        visit(definition);
        eachRoute(definition.children ?? [], visit);
    }
}

/** Runs `task` once the page has finished loading and the browser has a quiet moment. */
export function whenIdle(task: () => void): void {
    const schedule = () =>
        "requestIdleCallback" in window ? window.requestIdleCallback(() => task()) : setTimeout(task, 200);
    if (document.readyState === "complete") {
        schedule();
    } else {
        window.addEventListener("load", schedule, { once: true });
    }
}
