import { X } from "@lucide/solid";
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import { button, toast as toastStyles } from "@numsgil/design/recipes";

export interface ToastOptions {
    /** What happened, in a few words ("Deleted “Aldor”."). */
    message: string;
    /** The bar on its left: `ok` (the default), `warning` or `danger`. */
    tone?: "ok" | "warning" | "danger";
    /** One button beside the message ("Undo"). Pressing it closes the toast, then runs `run`. */
    action?: { label: string; run: () => unknown };
    /**
     * How long it stays, in milliseconds: by default 6 s, 10 s with an action. `null` keeps it
     * until it is closed. The time stops while the pointer or the focus is on a toast.
     */
    duration?: number | null;
    /**
     * A toast with the same key, if one is showing, is replaced in place rather than joined
     * by a new one: a state that changes ("Reconnecting…", then "Connected again.").
     */
    key?: string;
}

interface Entry {
    id: number;
    options: ToastOptions;
}

/** The toast showing with this key, if any: read before writing (Solid batches signal writes). */
function keyed(key: string | undefined): Entry | undefined {
    return key === undefined ? undefined : entries().find((entry) => entry.options.key === key);
}

/** At most this many at once: a new one pushes out the oldest. */
const MAX_SHOWN = 3;

/** The toasts on screen and their timers, module-wide: a page holds one `Toaster`. */
const [entries, setEntries] = createSignal<readonly Entry[]>([]);
/** Time left for each toast that goes by itself, and the timer counting it down (none while paused). */
const timers = new Map<number, { left: number; since: number; timer?: ReturnType<typeof setTimeout> }>();
let nextId = 1;
let paused = false;
let region: HTMLOListElement | undefined;

function start(id: number) {
    const time = timers.get(id);
    if (!time || paused) return;
    time.since = Date.now();
    time.timer = setTimeout(() => dismiss(id), time.left);
}

function stop(id: number) {
    const time = timers.get(id);
    if (!time?.timer) return;
    clearTimeout(time.timer);
    time.timer = undefined;
    time.left -= Date.now() - time.since;
}

function dismiss(id: number) {
    stop(id);
    timers.delete(id);
    setEntries((list) => list.filter((entry) => entry.id !== id));
}

/** While the reader is on a toast, none of them goes. */
function pause(next: boolean) {
    if (paused === next) return;
    paused = next;
    for (const id of timers.keys()) {
        if (next) stop(id);
        else start(id);
    }
}

/**
 * Shows a short message in a corner of the window, for something that just happened (a note
 * deleted, a save), with an optional button to act on it. Returns a function that closes it.
 * Needs a `<Toaster />` on the page; without one, nothing shows.
 *
 * ```tsx
 * toast({ message: `Deleted “${title}”.`, action: { label: "Undo", run: () => restore(id) } });
 * ```
 */
export function toast(options: ToastOptions): () => void {
    const id = nextId++;
    const duration = options.duration === undefined ? (options.action ? 10_000 : 6_000) : options.duration;
    if (duration !== null) {
        timers.set(id, { left: duration, since: 0 });
        start(id);
    }
    const replaced = keyed(options.key);
    if (replaced) {
        stop(replaced.id);
        timers.delete(replaced.id);
        setEntries((list) => list.map((entry) => (entry.id === replaced.id ? { id, options } : entry)));
    } else {
        // A toast pushed out keeps its timer, which then finds nothing to close.
        setEntries((list) => [...list, { id, options }].slice(-MAX_SHOWN));
    }
    // A modal opened since the region was shown sits above it in the top layer: come back on
    // top. Seen, not clickable: a modal makes the rest of the page inert until it closes.
    if (region?.isConnected && document.querySelector("dialog:modal")) {
        region.hidePopover();
        region.showPopover();
    }
    return () => dismiss(id);
}

/**
 * Where `toast()` messages show: render it once, beside the app's frame. It is a `popover`
 * kept open, so the messages sit in the top layer, and a live region, so screen readers say
 * them. On a phone they span the bottom of the window; from `sm`, its bottom right corner.
 */
export function Toaster() {
    const styles = toastStyles();
    onSettled(() => {
        if (region && !region.matches(":popover-open")) region.showPopover();
    });
    onCleanup(() => {
        region = undefined;
    });

    const leaving = (event: { currentTarget: Element; relatedTarget: EventTarget | null }) =>
        !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget));

    return (
        <ol
            ref={(element) => (region = element)}
            id="toaster"
            popover="manual"
            class={styles.root}
            aria-live="polite"
            aria-label="Notifications"
            onPointerOver={() => pause(true)}
            onPointerOut={(event) => leaving(event) && pause(false)}
            onFocusIn={() => pause(true)}
            onFocusOut={(event) => leaving(event) && pause(false)}
        >
            <For each={entries()}>
                {(entry) => (
                    <li class={toastItem(entry.options.tone)} data-toast={entry.id}>
                        <span class={styles.message}>{entry.options.message}</span>
                        <span class={styles.actions}>
                            <Show when={entry.options.action}>
                                {(action) => (
                                    <button
                                        type="button"
                                        class={button({ tone: "ghost", size: "sm" })}
                                        onClick={() => {
                                            dismiss(entry.id);
                                            action().run();
                                        }}
                                    >
                                        {action().label}
                                    </button>
                                )}
                            </Show>
                            <button
                                type="button"
                                class={button({ tone: "ghost", size: "icon" })}
                                aria-label="Close"
                                title="Close"
                                onClick={() => dismiss(entry.id)}
                            >
                                <X size={16} aria-hidden="true" />
                            </button>
                        </span>
                    </li>
                )}
            </For>
        </ol>
    );
}

/** Literal variants: Panda only generates the CSS of variants it can read. */
function toastItem(tone: ToastOptions["tone"]): string | undefined {
    if (tone === "warning") return toastStyles({ tone: "warning" }).item;
    if (tone === "danger") return toastStyles({ tone: "danger" }).item;
    return toastStyles({ tone: "ok" }).item;
}
