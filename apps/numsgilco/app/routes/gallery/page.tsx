import { Title } from "@solidjs/meta";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { Lightbox } from "@numsgil/design";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { bareButton } from "@/styled-system/recipes";
import { rpc } from "@/app/rpc.ts";
import type { CallWithRenders, Render } from "@/server/renders/store.ts";
import { galleryFilter } from "../_parts/gallery-filter.ts";
import { RenderInfo } from "./_parts/render-info.tsx";

/** How many calls the page lists (newest first). */
const LIMIT = 500;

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
    call: CallWithRenders;
    render: Render;
}

function Grid() {
    const list = createLiveQuery(rpc, "renders.list", () => {
        const filter = galleryFilter();
        return {
            limit: LIMIT,
            ...(filter.client === undefined ? {} : { client: filter.client }),
            ...(filter.month === undefined ? {} : { date: filter.month }),
        };
    });
    const shown = createMemo<Shown[]>(() =>
        list().calls.flatMap((call) => call.renders.map((render) => ({ call, render }))),
    );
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
                    ? "No renders yet. Ask Claude to generate some."
                    : `${shown().length} render${shown().length === 1 ? "" : "s"}${list().total > list().calls.length ? `, from the newest ${list().calls.length} calls` : ""}`}
            </p>
            <Show when={shown().length > 0}>
                <ul id="gallery" class={styles.grid}>
                    <For each={shown()}>
                        {(item, at) => (
                            <li>
                                <button
                                    type="button"
                                    class={`${bareButton()} ${styles.cell}`}
                                    data-render={item.render.id}
                                    aria-label={`Open: ${item.call.prompt.slice(0, 80)}`}
                                    onClick={() => setOpen(at())}
                                >
                                    <img
                                        class={styles.thumb}
                                        src={item.render.thumbUrl}
                                        alt=""
                                        loading="lazy"
                                        width={item.render.width}
                                        height={item.render.height}
                                    />
                                </button>
                            </li>
                        )}
                    </For>
                </ul>
            </Show>
            <Lightbox
                id="gallery-lightbox"
                label="Render"
                images={shown().map((item) => ({
                    src: item.render.url,
                    alt: item.call.prompt,
                    full: item.render.url,
                }))}
                index={index()}
                onIndex={setOpen}
                info={(i) => (
                    <Show when={shown()[i]}>{(item) => <RenderInfo call={item().call} render={item().render} />}</Show>
                )}
            />
        </>
    );
}

/** /gallery: the caller's renders, newest first; a click opens them in the lightbox. */
export default function GalleryPage() {
    return (
        <section class={styles.page}>
            <Title>Gallery · numsgil.co</Title>
            <h2 class={styles.title}>Gallery</h2>
            <Loading fallback={<p class={styles.count}>Loading…</p>}>
                <Grid />
            </Loading>
        </section>
    );
}
