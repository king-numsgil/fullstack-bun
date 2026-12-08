import { Search } from "@lucide/solid";
import { createSignal, onCleanup, Show, type Element as SolidElement } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { alert, button } from "@/styled-system/recipes";
import { setParams, textParam } from "./url-state.ts";

// What the spell and feat lists share: the heading with a count, the name search, the table's
// frame and the footer that loads more.

export const listStyles = {
    page: css({ display: "grid", gap: "5" }),
    head: css({ display: "grid", gap: "1" }),
    title: css({ margin: "0" }),
    count: css({ color: "muted", fontSize: "sm", margin: "0" }),
    tools: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2" }),
    search: css({ position: "relative", flex: "1", minWidth: "[12rem]", maxWidth: "[26rem]" }),
    searchIcon: css({
        position: "absolute",
        insetInlineStart: "2.5",
        top: "[50%]",
        transform: "translateY(-50%)",
        color: "muted",
        pointerEvents: "none",
    }),
    searchInput: css({ width: "full", paddingInlineStart: "8" }),
    // Wide tables scroll sideways on a phone instead of squashing.
    scroller: css({ overflowX: "auto" }),
    table: css({
        minWidth: "[40rem]",
        transitionProperty: "opacity",
        transitionDuration: "fast",
        // Loading for new filters: the old rows dim until the new ones arrive.
        "&[aria-busy=true]": { opacity: "[0.6]" },
        "& tbody tr": { cursor: "pointer" },
    }),
    name: css({ fontWeight: "semibold" }),
    dim: css({ color: "muted", fontSize: "sm" }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1" }),
    clamp: css({
        color: "muted",
        fontSize: "sm",
        lineClamp: "1",
    }),
    empty: css({ color: "muted", textAlign: "center", paddingBlock: "8", margin: "0" }),
    footer: css({ display: "grid", justifyItems: "center", paddingBlock: "3" }),
};

/** "Spells", and how many show of how many match. */
export function ListHead(props: { title: string; noun: string; shown: number; total: number; loaded: boolean }) {
    return (
        <div class={listStyles.head}>
            <h2 class={listStyles.title}>{props.title}</h2>
            <p class={listStyles.count} aria-live="polite">
                {props.loaded ? `Showing ${props.shown} of ${props.total} ${props.noun}` : "Loading…"}
            </p>
        </div>
    );
}

/**
 * The name search, bound to `?q=`: it shows what is typed at once, and the URL (so the list)
 * follows 300 ms after typing stops.
 */
export function SearchBox(props: { id: string; label: string }) {
    const [text, setText] = createSignal(textParam("q"));
    let timer: ReturnType<typeof setTimeout> | undefined;
    onCleanup(() => clearTimeout(timer));
    return (
        <div class={listStyles.search}>
            <Search size={16} class={listStyles.searchIcon} aria-hidden="true" />
            <input
                {...noAutofill}
                id={props.id}
                class={listStyles.searchInput}
                type="search"
                placeholder="Search by name…"
                aria-label={props.label}
                autocomplete="off"
                value={text()}
                onInput={(event) => {
                    const value = event.currentTarget.value;
                    setText(value);
                    clearTimeout(timer);
                    timer = setTimeout(() => setParams({ q: value.trim() }), 300);
                }}
            />
        </div>
    );
}

/** A failed load, with Retry. */
export function ListError(props: { message: string; onRetry: () => void }) {
    const a = alert({ tone: "danger" });
    return (
        <div class={a.root} role="alert">
            <span>{props.message}</span>
            <button type="button" class={button({ size: "sm" })} onClick={() => props.onRetry()}>
                Retry
            </button>
        </div>
    );
}

/** Below the table: what loads the next page when it comes into view, and how that went. */
export function ListFooter(props: {
    sentinel: (element: Element) => void;
    loadingMore: boolean;
    moreFailed: boolean;
    onRetry: () => void;
    children?: SolidElement;
}) {
    return (
        <div class={listStyles.footer}>
            {props.children}
            <div ref={props.sentinel} style={{ height: "1px", width: "100%" }} />
            <Show when={props.loadingMore}>
                <p class={listStyles.dim}>Loading more…</p>
            </Show>
            <Show when={props.moreFailed}>
                <ListError message="Couldn't load more." onRetry={props.onRetry} />
            </Show>
        </div>
    );
}
