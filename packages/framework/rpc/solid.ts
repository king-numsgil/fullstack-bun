import { createMemo, onCleanup, refresh, type SourceAccessor } from "solid-js";
import type { InputOf, OutputOf, ProcedureAt, QueryKey, RpcClient } from "./client.ts";

/**
 * Calls a query and keeps the result up to date. Whenever any mutation (from this
 * tab, another tab, or a plain HTTP request) invalidates one of the query's tags,
 * it refetches by itself, and so does every page showing it.
 *
 * Use it inside a component or a route loader: it stops listening when that is
 * unmounted. The result is read like a signal, `todos()`. The first time, reading it
 * shows the nearest <Loading> fallback until data arrives; later refetches keep the
 * old data on screen until the new data is in. A failed call is thrown where the
 * result is read, so the nearest <Errored> boundary shows it.
 *
 * Pass the input as a function: when the signals it reads change (a route param,
 * say), the query is called again with the new input.
 *
 * The key is the query's dotted name, as in `rpc.api`: "todos.list" for `rpc.api.todos.list`.
 *
 * ```tsx
 * const todos = createLiveQuery(rpc, "todos.list");
 * const todo = createLiveQuery(rpc, "todos.get", () => ({ id: props.id }));
 * ```
 */
// `const K`: K's constraint depends on R, inferred in the same call, and without
// `const` TypeScript widens the key to every query key at once.
export function createLiveQuery<R, const K extends QueryKey<R>>(
    client: RpcClient<R>,
    key: K,
    input?: () => InputOf<ProcedureAt<R, K>>,
): SourceAccessor<OutputOf<ProcedureAt<R, K>>> {
    let stopListening: (() => void) | undefined;
    // Numbers each call. Solid drops the value of a call that was superseded (the input
    // changed while it was in flight), but not the code after its await: only the latest
    // call may subscribe, or a slow answer for an old input would swap the listener to
    // its tags, and one landing after cleanup would subscribe forever.
    let latest = 0;
    onCleanup(() => {
        latest++;
        stopListening?.();
    });

    const result = createMemo(async () => {
        const call = ++latest;
        // Read before the first await so the input is tracked.
        const value = input?.() as InputOf<ProcedureAt<R, K>>;
        // `live`: the server subscribes this connection to the result's tags.
        const { data, tags } = await client.call(key, value, { live: true });
        if (call === latest) {
            // The new listener first: a tag shared with the previous result keeps a
            // listener throughout, so the client never tells the server to drop it.
            const previous = stopListening;
            stopListening = client.onInvalidate(tags, () => {
                void refresh(result);
            });
            previous?.();
        } else {
            // Superseded, or answered after cleanup: the server subscribed for this answer
            // too. Listening and stopping at once releases the tags nothing else uses.
            client.onInvalidate(tags, () => undefined)();
        }
        return data;
    });
    return result;
}
