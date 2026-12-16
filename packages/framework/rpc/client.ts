// Browser client: typed calls over one WebSocket, plus tag invalidation listeners.
// It imports only the server's *types*, so no server code reaches the bundle.
import { decode, encode } from "./codec.ts";
import { RpcError } from "./errors.ts";
import type { ClientMessage, ServerMessage } from "./protocol.ts";

type TypesOf<P> = P extends { readonly "~types"?: infer T } ? NonNullable<T> : never;
/** What a procedure takes from the client (before validation). */
export type InputOf<P> = TypesOf<P> extends { input: infer I } ? I : never;
/** What a procedure gives back. */
export type OutputOf<P> = TypesOf<P> extends { output: infer O } ? O : never;
/** "query" or "mutation". */
export type KindOf<P> = TypesOf<P> extends { kind: infer K } ? K : never;

type Call<P> = [InputOf<P>] extends [void] ? () => Promise<OutputOf<P>> : (input: InputOf<P>) => Promise<OutputOf<P>>;

/** A procedure, as opposed to a branch of the procedure tree. */
type IsProcedure<T> = T extends { readonly kind: "query" | "mutation"; readonly handler: unknown } ? true : false;

/** The procedure tree as typed async functions: `api.todos.add(input)`. */
export type Api<R> = {
    readonly [K in keyof R]: IsProcedure<R[K]> extends true ? Call<R[K]> : Api<R[K]>;
};

/** Every procedure's dotted key: "ping" | "todos.add" | "todos.list" | ... */
export type ProcedureKey<R, Prefix extends string = ""> = {
    [K in keyof R & string]: IsProcedure<R[K]> extends true ? `${Prefix}${K}` : ProcedureKey<R[K], `${Prefix}${K}.`>;
}[keyof R & string];

/** The keys of the procedures that are queries (the ones that can be live): "todos.list" | ... */
export type QueryKey<R> = {
    [K in ProcedureKey<R>]: KindOf<ProcedureAt<R, K>> extends "query" ? K : never;
}[ProcedureKey<R>];

/** The procedure at a dotted key: ProcedureAt<typeof procedures, "todos.add">. */
export type ProcedureAt<R, K extends string> = K extends `${infer Head}.${infer Rest}`
    ? Head extends keyof R
        ? ProcedureAt<R[Head], Rest>
        : never
    : K extends keyof R
      ? R[K]
      : never;

export interface RpcClient<R> {
    /** `rpc.api.todos.add({ title })`: resolves with the result or rejects with an RpcError. */
    readonly api: Api<R>;
    /**
     * Lower level: call by dotted key, and also get the tags a query result depends on.
     * With `live: true` (createLiveQuery), the server also subscribes this connection to
     * those tags once the query succeeds.
     */
    call<K extends ProcedureKey<R>>(
        key: K,
        input: InputOf<ProcedureAt<R, K>>,
        options?: { live?: boolean },
    ): Promise<{ data: OutputOf<ProcedureAt<R, K>>; tags: string[] }>;
    /**
     * Runs `listener` when any of the tags is invalidated, or after a reconnect. Returns an
     * unsubscribe. It only listens: the server sends a tag's invalidations to this
     * connection once a live call returned that tag.
     */
    onInvalidate(tags: readonly string[], listener: () => void): () => void;
    /**
     * Runs `listener` with each value the server pushes on the tag (`push(tag, data)`).
     * Returns an unsubscribe. Like `onInvalidate` it only listens: data arrives once a
     * live query returned the tag on this connection, so keep one running beside it (the
     * query also gives the state from before you started listening, and after a reconnect).
     */
    onPush(tag: string, listener: (data: unknown) => void): () => void;
    /**
     * Closes the WebSocket and opens a new one right away. The server builds a socket's
     * context when it opens, so call this after the session changes (login, logout):
     * calls from then on run as the new user, and every live query refetches. A call
     * already sent on the old socket fails with DISCONNECTED.
     */
    reconnect(): void;
    close(): void;
    /** Whether the WebSocket is open now. */
    readonly connected: boolean;
    /**
     * Runs `listener` with `false` when the open connection drops, and `true` when it is open
     * again (not on each failed attempt in between). `reconnect()` makes a drop too, followed
     * at once by the new connection. Returns an unsubscribe.
     */
    onConnectionChange(listener: (connected: boolean) => void): () => void;
}

export interface RpcClientOptions {
    /** Default: `ws(s)://<current host>/_rpc`. */
    url?: string;
}

interface Pending {
    resolve: (value: { data: unknown; tags: string[] }) => void;
    reject: (error: RpcError) => void;
    sent: boolean;
}

/**
 * Connects the browser to your procedures over one WebSocket.
 *
 * Give it your procedures' *type* (`typeof procedures`, imported with `import type`)
 * and every call is checked: input, output, and the procedure name. No server code
 * ends up in the browser bundle.
 *
 * It connects right away and reconnects by itself (waiting a little longer after each
 * failure, up to 5 seconds). Calls made while disconnected wait and are sent once
 * connected. A call already sent when the connection drops fails with DISCONNECTED
 * rather than being resent, since a mutation might otherwise run twice. After a
 * reconnect, every live query refetches, in case it missed a change.
 *
 * Create one per app, at module level, so it survives hot reloads.
 *
 * @example
 * import type { procedures } from "@/server/api.gen.ts";
 * export const rpc = createRpcClient<typeof procedures>();
 *
 * const todo = await rpc.api.addTodo({ title: "milk" });
 */
export function createRpcClient<R>(options: RpcClientOptions = {}): RpcClient<R> {
    const url = options.url ?? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/_rpc`;
    const pending = new Map<number, Pending>();
    const outbox: { id?: number; text: string }[] = [];
    const listeners = new Map<string, Set<() => void>>();
    const pushListeners = new Map<string, Set<(data: unknown) => void>>();
    /** Every live listener, tagged or not: all of them refetch after a reconnect. */
    const live = new Set<() => void>();
    let socket: WebSocket | null = null;
    let nextId = 1;
    let attempt = 0;
    let connectedBefore = false;
    let closed = false;
    /** Set by reconnect(): the next close reconnects at once instead of after a delay. */
    let reconnectNow = false;
    let open = false;
    const connectionListeners = new Set<(connected: boolean) => void>();
    function setOpen(next: boolean): void {
        if (open === next) {
            return;
        }
        open = next;
        for (const listener of connectionListeners) {
            listener(next);
        }
    }

    // Several tags of one query can be invalidated at once; run each listener once.
    const due = new Set<() => void>();
    function schedule(listener: () => void): void {
        if (due.size === 0) {
            queueMicrotask(() => {
                const run = [...due];
                due.clear();
                for (const fn of run) {
                    fn();
                }
            });
        }
        due.add(listener);
    }

    function transmit(text: string, id?: number): void {
        if (socket?.readyState === WebSocket.OPEN) {
            socket.send(text);
            if (id !== undefined) {
                const entry = pending.get(id);
                if (entry) {
                    entry.sent = true;
                }
            }
        } else {
            outbox.push({ id, text });
        }
    }

    function send(message: ClientMessage): void {
        transmit(JSON.stringify(message), message.t === "call" ? message.id : undefined);
    }

    function connect(): void {
        const ws = new WebSocket(url);
        socket = ws;
        ws.onopen = () => {
            attempt = 0;
            for (const { id, text } of outbox.splice(0)) {
                transmit(text, id);
            }
            // Invalidations may have been missed while disconnected, and the session may
            // have changed (reconnect()): refetch everything live, with or without tags.
            // Each refetch is a live call, which subscribes the new connection again, with
            // the rights of its session.
            if (connectedBefore) {
                live.forEach(schedule);
            }
            connectedBefore = true;
            setOpen(true);
        };
        ws.onmessage = (event) => {
            const message: ServerMessage = JSON.parse(String(event.data));
            if (message.t === "invalidate") {
                for (const tag of message.tags) {
                    listeners.get(tag)?.forEach(schedule);
                }
                return;
            }
            if (message.t === "push") {
                const set = pushListeners.get(message.tag);
                if (set) {
                    const data = decode(message.data);
                    for (const listener of set) {
                        listener(data);
                    }
                }
                return;
            }
            const entry = pending.get(message.id);
            if (!entry) {
                return;
            }
            pending.delete(message.id);
            if (message.ok) {
                try {
                    entry.resolve({ data: decode(message.data), tags: message.tags });
                } catch (error) {
                    entry.reject(error instanceof RpcError ? error : new RpcError("INTERNAL", "Malformed result"));
                }
            } else {
                entry.reject(RpcError.fromPayload(message.error));
            }
        };
        ws.onclose = () => {
            // A call that reached the server may or may not have run: fail it rather
            // than retry it (a mutation could run twice). Unsent calls wait in the outbox.
            for (const [id, entry] of pending) {
                if (entry.sent) {
                    pending.delete(id);
                    entry.reject(new RpcError("DISCONNECTED", "Connection lost"));
                }
            }
            setOpen(false);
            if (closed) {
                return;
            }
            if (reconnectNow) {
                reconnectNow = false;
                connect();
            } else {
                setTimeout(connect, Math.min(5000, 250 * 2 ** attempt++));
            }
        };
    }

    function call(
        key: string,
        input: unknown,
        options: { live?: boolean } = {},
    ): Promise<{ data: unknown; tags: string[] }> {
        const id = nextId++;
        return new Promise((resolve, reject) => {
            pending.set(id, { resolve, reject, sent: false });
            send({
                t: "call",
                id,
                key,
                ...(input === undefined ? {} : { input: encode(input) }),
                ...(options.live ? { live: true as const } : {}),
            });
        });
    }

    function onInvalidate(tags: readonly string[], listener: () => void): () => void {
        live.add(listener);
        for (const tag of tags) {
            let set = listeners.get(tag);
            if (!set) {
                set = new Set();
                listeners.set(tag, set);
            }
            set.add(listener);
        }
        return () => {
            live.delete(listener);
            const removed: string[] = [];
            for (const tag of tags) {
                const set = listeners.get(tag);
                if (set?.delete(listener) && set.size === 0) {
                    listeners.delete(tag);
                    if (!pushListeners.has(tag)) {
                        removed.push(tag);
                    }
                }
            }
            if (removed.length > 0) {
                send({ t: "unsub", tags: removed });
            }
        };
    }

    function onPush(tag: string, listener: (data: unknown) => void): () => void {
        // Wrapped, so the same function listening twice unsubscribes once each time.
        const entry = (data: unknown) => listener(data);
        let set = pushListeners.get(tag);
        if (!set) {
            set = new Set();
            pushListeners.set(tag, set);
        }
        set.add(entry);
        return () => {
            const current = pushListeners.get(tag);
            if (current?.delete(entry) && current.size === 0) {
                pushListeners.delete(tag);
                // The server keeps the socket subscribed while a live query still needs the tag.
                if (!listeners.has(tag)) {
                    send({ t: "unsub", tags: [tag] });
                }
            }
        };
    }

    /**
     * `api.todos.add(input)`: each property access adds a level to the path, and
     * calling it sends the dotted key ("todos.add"). The client does not know which
     * names exist; the types do, and the server answers NOT_FOUND for the rest.
     */
    function branch(path: string[]): unknown {
        const callAtPath = (input?: unknown) => call(path.join("."), input).then((result) => result.data);
        return new Proxy(callAtPath, {
            get(_target, name) {
                // Not a thenable: `await rpc.api.todos` must not call a procedure named "then".
                if (typeof name !== "string" || name === "then") {
                    return undefined;
                }
                return branch([...path, name]);
            },
        });
    }
    const api = branch([]);

    connect();

    return {
        // The proxy builds each method from its key at runtime; the types come from R.
        api: api as Api<R>,
        call: call as RpcClient<R>["call"],
        onInvalidate,
        onPush,
        reconnect() {
            if (closed || !socket || socket.readyState === WebSocket.CLOSED) {
                return;
            }
            reconnectNow = true;
            socket.close();
        },
        close() {
            closed = true;
            socket?.close();
        },
        get connected() {
            return open;
        },
        onConnectionChange(listener) {
            connectionListeners.add(listener);
            return () => connectionListeners.delete(listener);
        },
    };
}
