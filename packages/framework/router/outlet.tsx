// Where nested routes render, and the error screen used when a route has none.
import {
    createContext,
    Loading,
    Show,
    useContext,
    type Accessor,
    type Component,
    type Element as SolidElement,
} from "solid-js";
import type { ErrorProps } from "./route.ts";

export interface OutletState {
    depth: number;
    Level: Component<{ depth: number }>;
    /** Whether a child route is matched at this depth. */
    filled: Accessor<boolean>;
}

export const OutletContext = createContext<OutletState | null>(null);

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

export function DefaultError(props: ErrorProps) {
    const message = () => (props.error instanceof Error ? props.error.message : String(props.error));
    return (
        <div id="route-error" role="alert">
            <p>Something went wrong: {message()}</p>
            <button onClick={() => props.retry()}>Retry</button>
        </div>
    );
}
