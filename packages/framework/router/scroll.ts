// Where the window was scrolled, per history entry: a new navigation starts at the top, and
// Back, Forward and a reload come back to where the reader was.
//
// The browser's own restoration cannot do it in an app like this: it scrolls on popstate,
// before the router has rendered the page (its chunk and data are still on their way), so
// the page is too short and the reader lands at the top. Here each entry carries a key in
// its history state; a scroll listener records the position for the current key; going
// back scrolls there again on every frame until the page is tall enough and has stopped
// growing, the reader scrolls themselves, or a few seconds pass. Positions survive a
// reload in sessionStorage.

const STORAGE = "numsgil:scroll";
const KEY = "numsgilScrollKey";
/** How long the page must stop growing before a restore counts as done. */
const SETTLE_MS = 300;
/** A restore gives up after this. */
const GIVE_UP_MS = 4000;
/** What the reader does that ends a restore: their scroll wins. */
const INTERRUPTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

type Position = [number, number];

function keyOf(state: unknown): string | null {
    if (typeof state === "object" && state !== null && KEY in state) {
        const key = (state as Record<string, unknown>)[KEY];
        return typeof key === "string" ? key : null;
    }
    return null;
}

function readStored(): Map<string, Position> {
    try {
        const parsed: unknown = JSON.parse(sessionStorage.getItem(STORAGE) ?? "[]");
        if (!Array.isArray(parsed)) return new Map();
        return new Map(
            parsed.filter(
                (entry): entry is [string, Position] =>
                    Array.isArray(entry) &&
                    typeof entry[0] === "string" &&
                    Array.isArray(entry[1]) &&
                    typeof entry[1][0] === "number" &&
                    typeof entry[1][1] === "number",
            ),
        );
    } catch {
        return new Map();
    }
}

export interface ScrollKeeper {
    /**
     * Records where the current entry is, before the history changes (before pushState, and
     * on popstate before rendering): its last scroll event may not have been dispatched yet.
     */
    leave(): void;
    /** The history state for a new entry (pass it to pushState), then `entered()` once pushed. */
    newEntry(): Record<string, string>;
    /** The history state that keeps the current entry's key (pass it to replaceState). */
    sameEntry(): Record<string, string>;
    /** After a push: the new entry starts at the top. */
    entered(state: unknown): void;
    /** After popstate (Back, Forward): back to where that entry was, once the page has rendered. */
    returned(state: unknown): void;
}

export function createScrollKeeper(): ScrollKeeper {
    history.scrollRestoration = "manual";
    const positions = readStored();
    let stopRestoring: (() => void) | null = null;

    /** Gives the current entry a key when it has none (the first page, or a push from outside the router). */
    const stamp = (): string => {
        const key = crypto.randomUUID();
        const state = typeof history.state === "object" && history.state !== null ? history.state : {};
        history.replaceState({ ...state, [KEY]: key }, "");
        return key;
    };
    let current = keyOf(history.state) ?? stamp();
    const record = () => positions.set(current, [window.scrollX, window.scrollY]);

    window.addEventListener(
        "scroll",
        () => {
            // A restore's own scrolling (and the page clamping it while it grows) is not the reader's.
            if (stopRestoring === null) record();
        },
        { passive: true },
    );
    window.addEventListener("pagehide", () => {
        if (stopRestoring === null) record();
        try {
            // The latest entries only: a long session must not fill sessionStorage.
            sessionStorage.setItem(STORAGE, JSON.stringify([...positions].slice(-200)));
        } catch {
            // Storage full or refused: positions are lost on reload, nothing worse.
        }
    });

    function restore([x, y]: Position): void {
        stopRestoring?.();
        // The top is always there, and stays put as the page grows: once is enough. Waiting
        // would fight whatever scrolls next (a link to an anchor, the page's own code, a test).
        if (x === 0 && y === 0) {
            window.scrollTo(0, 0);
            record();
            return;
        }
        const started = performance.now();
        let height = -1;
        let stableSince = started;
        let frame = 0;
        const stop = () => {
            cancelAnimationFrame(frame);
            for (const event of INTERRUPTS) window.removeEventListener(event, stop);
            stopRestoring = null;
            record();
        };
        const step = (now: number) => {
            window.scrollTo(x, y);
            const reached = Math.abs(window.scrollY - y) <= 1 && Math.abs(window.scrollX - x) <= 1;
            const grown = document.documentElement.scrollHeight;
            if (grown !== height) {
                height = grown;
                stableSince = now;
            }
            if ((reached && now - stableSince >= SETTLE_MS) || now - started >= GIVE_UP_MS) {
                stop();
                return;
            }
            frame = requestAnimationFrame(step);
        };
        for (const event of INTERRUPTS) window.addEventListener(event, stop, { passive: true });
        stopRestoring = stop;
        frame = requestAnimationFrame(step);
    }

    // A reload lands on an entry that was scrolled before.
    const saved = positions.get(current);
    if (saved) restore(saved);

    return {
        leave() {
            if (stopRestoring === null) record();
        },
        newEntry: () => ({ [KEY]: crypto.randomUUID() }),
        sameEntry: () => ({ [KEY]: current }),
        entered(state) {
            stopRestoring?.();
            current = keyOf(state) ?? stamp();
            window.scrollTo(0, 0);
            record();
        },
        returned(state) {
            stopRestoring?.();
            current = keyOf(state) ?? stamp();
            restore(positions.get(current) ?? [0, 0]);
        },
    };
}
