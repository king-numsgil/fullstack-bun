import { Title } from "@solidjs/meta";
import { createEffect, createMemo, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { Lightbox } from "@numsgil/design";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { bareButton } from "@/styled-system/recipes";
import { rpc } from "@/app/rpc.ts";
import type { GalleryCall, Render } from "@/server/renders/store.ts";
import { galleryFilter, shownFilter, type ShownFilter } from "../_parts/gallery-filter.ts";
import { RenderInfo, type Removed } from "./_parts/render-info.tsx";

/** How many calls (newest first) each page of the grid lists. */
const PAGE = 60;

const styles = {
    page: css({ display: "grid", gap: "4" }),
    title: css({ margin: "0" }),
    count: css({ color: "muted", fontSize: "sm", margin: "0" }),
    grid: css({
        display: "grid",
        gap: "2",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 9rem), 1fr))",
        listStyle: "none",
        padding: "0",
        margin: "0",
    }),
    cell: css({ display: "block", width: "full", aspectRatio: "square", background: "raised" }),
    thumb: css({ display: "block", width: "full", height: "full", objectFit: "cover" }),
};

/** One render in the grid, with the call it came from. */
interface Shown {
    call: GalleryCall;
    render: Render;
}

/** A filter as `renders.list` takes it. */
const asInput = (filter: ShownFilter) => ({
    ...(filter.client === null ? {} : { client: filter.client }),
    ...(filter.month === undefined ? {} : { date: filter.month }),
});

/**
 * The grid, for one filter (the page makes a new one when it changes). Each page of calls is
 * fetched once: the first when the grid opens, the next ones as its end comes within a screen.
 * Only the calls made since the first page are live (they show as they finish, on top).
 * Deletes made here are taken out of the grid on the spot; one made on another device shows
 * after a reload.
 */
function Grid(props: { filter: ShownFilter }) {
    const input = asInput(props.filter);
    const first = createMemo(() => rpc.api.renders.list({ ...input, limit: PAGE }));
    const newer = createLiveQuery(rpc, "renders.list", () => {
        const top = first().calls[0]?.id;
        return { ...input, limit: 200, ...(top === undefined ? {} : { after: top }) };
    });
    const [older, setOlder] = createSignal<GalleryCall[]>([]);
    const [removed, setRemoved] = createSignal<ReadonlySet<string>>(new Set());

    const calls = createMemo(() => {
        const gone = removed();
        // Three runs that never overlap: since the first page, the first page, the pages after.
        return [...newer().calls, ...first().calls, ...older()]
            .filter((call) => !gone.has(call.id))
            .map((call) => ({ ...call, renders: call.renders.filter((render) => !gone.has(render.id)) }))
            .filter((call) => call.renders.length > 0);
    });
    const shown = createMemo<Shown[]>(() =>
        calls().flatMap((call) => call.renders.map((render) => ({ call, render }))),
    );
    const total = () => first().total + newer().calls.length;

    // Plain state for loading pages: the observer's callback must not read the queries (a live
    // query read outside tracking throws while it refetches), and Solid batches writes.
    let last: string | undefined;
    let ended = true;
    let busy = false;
    let near = false;
    let disposed = false;
    let loaded: GalleryCall[] = [];
    createEffect(
        () => first(),
        (page) => {
            last = page.calls.at(-1)?.id;
            ended = page.calls.length < PAGE;
            void more();
        },
    );

    async function more() {
        if (busy || ended || !near || last === undefined) return;
        busy = true;
        try {
            const page = await rpc.api.renders.list({ ...input, limit: PAGE, before: last });
            if (disposed) return;
            loaded = [...loaded, ...page.calls];
            setOlder(loaded);
            last = page.calls.at(-1)?.id ?? last;
            ended = page.calls.length < PAGE;
        } catch {
            // Scrolling again (or a reload) asks again.
            near = false;
        } finally {
            busy = false;
        }
        // The end may still be in view (a tall screen): observing again tells.
        recheck();
    }

    let observer: IntersectionObserver | undefined;
    let end: Element | undefined;
    function recheck() {
        if (observer && end) {
            observer.unobserve(end);
            observer.observe(end);
        }
    }
    function watchEnd(element: Element) {
        end = element;
        observer = new IntersectionObserver(
            (entries) => {
                near = entries.some((entry) => entry.isIntersecting);
                void more();
            },
            { rootMargin: "100% 0px" },
        );
        observer.observe(element);
    }
    onCleanup(() => {
        disposed = true;
        observer?.disconnect();
    });

    let gone = new Set<string>();
    function remove(what: Removed) {
        gone = new Set([...gone, what.id]);
        setRemoved(gone);
    }

    const [open, setOpen] = createSignal<number | null>(null);
    // A render deleted from the lightbox: show the next one, or close on the last.
    const index = () => {
        const at = open();
        if (at === null || shown().length === 0) return null;
        return Math.min(at, shown().length - 1);
    };

    return (
        <>
            <p class={styles.count}>
                {shown().length === 0
                    ? "No renders here yet."
                    : `${shown().length} render${shown().length === 1 ? "" : "s"}${total() > calls().length ? `, from the newest ${calls().length} of ${total()} calls` : ""}`}
            </p>
            <Show when={shown().length > 0}>
                <ul id="gallery" class={styles.grid}>
                    <For each={shown()} keyed={(item) => item.render.id}>
                        {(item, at) => (
                            <li>
                                <button
                                    type="button"
                                    class={`${bareButton()} ${styles.cell}`}
                                    data-render={item().render.id}
                                    aria-label={`Open: ${item().call.title}`}
                                    onClick={() => setOpen(at())}
                                >
                                    <img
                                        class={styles.thumb}
                                        src={item().render.thumbUrl}
                                        alt=""
                                        loading="lazy"
                                        width={item().render.width}
                                        height={item().render.height}
                                    />
                                </button>
                            </li>
                        )}
                    </For>
                </ul>
            </Show>
            <div ref={watchEnd} aria-hidden="true" />
            <Lightbox
                id="gallery-lightbox"
                label="Render"
                images={shown().map((item) => ({
                    src: item.render.url,
                    alt: item.call.title,
                    full: item.render.url,
                }))}
                index={index()}
                onIndex={setOpen}
                info={(i) => (
                    <Show when={shown()[i]}>
                        {(item) => <RenderInfo call={item().call} render={item().render} onRemoved={remove} />}
                    </Show>
                )}
            />
        </>
    );
}

/**
 * /gallery: the caller's renders, newest first, of the client and month in the address
 * (claude.ai by default); a click opens them in the lightbox.
 */
export default function GalleryPage() {
    const facets = createLiveQuery(rpc, "renders.facets");
    // The same object while the filter is the same (facets refetch on every change): the
    // grid below is made again only for a new filter, and gets it as a plain value.
    const filter = createMemo(() => shownFilter(galleryFilter(), facets()), {
        equals: (a, b) => a.client === b.client && a.month === b.month,
    });
    return (
        <section class={styles.page}>
            <Title>Gallery · numsgil.co</Title>
            <h2 class={styles.title}>Gallery</h2>
            <Loading fallback={<p class={styles.count}>Loading…</p>}>
                {/* A new grid for each filter: its pages start again. */}
                <For each={[filter()]}>{(shown) => <Grid filter={shown} />}</For>
            </Loading>
        </section>
    );
}
