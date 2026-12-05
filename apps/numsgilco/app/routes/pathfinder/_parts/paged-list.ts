import { createEffect, createSignal, onCleanup } from "solid-js";

/** How many rows a page asks for. */
export const PAGE_SIZE = 50;

export interface Page<T> {
    data: T[];
    total: number;
}

/**
 * A list that loads page by page as it scrolls, like the old app's `useInfiniteList`. It loads
 * from the first page again whenever `key` changes (the filters), drops answers to an older
 * key, and asks for the next page when the element given to `sentinel` comes within 200 px of
 * the screen. A failed page stops loading until `retry()`, so an error cannot loop.
 *
 * Plain calls, not a live query: the rules only change on import.
 */
export function createPagedList<T>(key: () => string, fetchPage: (offset: number) => Promise<Page<T>>) {
    const [items, setItems] = createSignal<T[]>([]);
    const [total, setTotal] = createSignal(0);
    const [loaded, setLoaded] = createSignal(false);
    const [pending, setPending] = createSignal(false);
    const [failed, setFailed] = createSignal(false);
    const [loadingMore, setLoadingMore] = createSignal(false);
    const [moreFailed, setMoreFailed] = createSignal(false);

    let current = 0;
    /** What is shown, kept here too: Solid batches writes, so a signal read right after a write is stale. */
    let shown: T[] = [];
    let count = 0;
    let busy = false;
    let observer: IntersectionObserver | undefined;
    let watched: Element | undefined;

    async function loadFirst() {
        const ask = ++current;
        setPending(true);
        try {
            const page = await fetchPage(0);
            if (ask !== current) return;
            shown = page.data;
            count = page.total;
            setItems(shown);
            setTotal(count);
            setFailed(false);
            setMoreFailed(false);
        } catch {
            if (ask === current) setFailed(true);
        } finally {
            if (ask === current) {
                setLoaded(true);
                setPending(false);
                busy = false;
                setLoadingMore(false);
                recheck();
            }
        }
    }

    async function loadNext() {
        if (busy || shown.length >= count) return;
        const ask = current;
        busy = true;
        setLoadingMore(true);
        try {
            const page = await fetchPage(shown.length);
            if (ask !== current) return;
            shown = [...shown, ...page.data];
            count = page.total;
            setItems(shown);
            setTotal(count);
        } catch {
            if (ask === current) setMoreFailed(true);
        } finally {
            if (ask === current) {
                busy = false;
                setLoadingMore(false);
                recheck();
            }
        }
    }

    /** Observing again reports whether the sentinel is still in view: a short page loads the next one. */
    function recheck() {
        if (observer && watched) {
            observer.unobserve(watched);
            observer.observe(watched);
        }
    }

    createEffect(key, () => {
        void loadFirst();
    });

    function sentinel(element: Element) {
        watched = element;
        observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting) && !failed() && !moreFailed() && !pending()) {
                    void loadNext();
                }
            },
            { rootMargin: "200px" },
        );
        observer.observe(element);
    }
    onCleanup(() => observer?.disconnect());

    function retry() {
        if (failed()) {
            void loadFirst();
        } else {
            setMoreFailed(false);
            recheck();
        }
    }

    return { items, total, loaded, pending, failed, loadingMore, moreFailed, retry, sentinel };
}
