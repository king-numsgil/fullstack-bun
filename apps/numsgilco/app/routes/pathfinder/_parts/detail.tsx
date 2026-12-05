import { X } from "@lucide/solid";
import { createEffect, onCleanup, onSettled, type Element as SolidElement } from "solid-js";
import { css } from "@/styled-system/css";
import { button, dialog } from "@/styled-system/recipes";
import { location, navigate } from "@/app/router.ts";

// A spell or feat opens as a dialog over its list, as in the old app. Each history entry of an
// open entry records how many such steps it is from the list (1: opened from the list; a link
// to another feat inside adds one; 0: reached any other way, a shared link or the palette).
// Closing goes back that many steps, so Back from the list never reopens what was closed;
// from a depth of 0 it replaces the entry with the list, filters kept. The count lives in
// history.state beside the router's own key, so Back and Forward carry it.

const STATE_KEY = "detailDepth";

/** The depth the next entry gets: set by a click on a link to one, read when it shows. */
let nextDepth = 0;

function depthOfEntry(): number | undefined {
    const state: unknown = history.state;
    if (typeof state === "object" && state !== null && STATE_KEY in state) {
        const depth = (state as Record<string, unknown>)[STATE_KEY];
        return typeof depth === "number" ? depth : undefined;
    }
    return undefined;
}

/**
 * A click on a list's row: a link in it opens its entry one step from the list; elsewhere
 * in the row, the row's entry (`href`) opens the same way.
 */
export function openFromList(event: MouseEvent, href: string) {
    nextDepth = 1;
    if (event.target instanceof Element && event.target.closest("a[href]")) return;
    navigate(href as Parameters<typeof navigate>[0]);
}

const styles = {
    root: css({
        width: "[min(48rem, calc(100vw - 1rem))]",
        maxWidth: "[none]",
        maxHeight: "[calc(100dvh - 2rem)]",
        overflowY: "auto",
        overflowWrap: "anywhere",
        // On a phone the whole screen.
        smDown: { width: "full", height: "full", maxHeight: "[100dvh]", margin: "0", borderWidth: "[0]" },
    }),
    head: css({
        position: "sticky",
        top: "0",
        zIndex: "sticky",
        display: "flex",
        alignItems: "start",
        gap: "3",
        paddingInline: "5",
        paddingBlock: "4",
        background: "surface",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    // It takes focus on opening, so the keyboard and screen readers start there: no ring.
    title: css({ margin: "0", flex: "1", fontSize: "2xl", _focusVisible: { outline: "none" } }),
    body: css({ display: "grid", gap: "4", padding: "5" }),
};

/**
 * The dialog an entry opens in, over its list (`listPath`, whose filters stay in the URL).
 * Escape, a click outside or the close button closes it. Links inside to other entries of the
 * same list open them one step further.
 */
export function DetailDialog(props: { id: string; listPath: string; title: string; children?: SolidElement }) {
    let box: HTMLDialogElement | undefined;
    const d = dialog();

    // Each entry shown records its depth, once (Back and Forward find it already there).
    createEffect(
        () => location().pathname,
        () => {
            if (depthOfEntry() === undefined) {
                history.replaceState({ ...(history.state as object | null), [STATE_KEY]: nextDepth }, "");
            }
            nextDepth = 0;
        },
    );

    let title: HTMLHeadingElement | undefined;
    let shown = true;
    // Once in the page: showModal() needs the dialog connected.
    onSettled(() => {
        if (box && !box.open) {
            box.showModal();
            // On the title, not the first button (the close button, ringed from the start).
            // Chrome ignores `autofocus` on a dialog, and a dialog may not take a tabindex.
            title?.focus();
        }
    });
    onCleanup(() => (shown = false));

    function close() {
        // Left already (Back, a link elsewhere): the page moved on, nothing to undo.
        if (!shown) return;
        const depth = depthOfEntry() ?? 0;
        if (depth > 0) {
            history.go(-depth);
        } else {
            navigate(`${props.listPath}${location().search}` as Parameters<typeof navigate>[0], { replace: true });
        }
    }

    return (
        <dialog
            ref={(element) => (box = element)}
            id={props.id}
            class={`${d.root} ${styles.root}`}
            closedby="any"
            aria-labelledby={`${props.id}-title`}
            onClose={close}
            onClick={(event) => {
                if (event.target instanceof Element && event.target.closest("a[href^='/pathfinder/']")) {
                    // Opened from elsewhere (0), the next one is too: closing it shows the list.
                    const depth = depthOfEntry() ?? 0;
                    nextDepth = depth > 0 ? depth + 1 : 0;
                }
            }}
        >
            <header class={styles.head}>
                <h2 ref={(element) => (title = element)} id={`${props.id}-title`} class={styles.title} tabindex={-1}>
                    {props.title}
                </h2>
                <button
                    type="button"
                    class={button({ tone: "ghost", size: "icon" })}
                    aria-label="Close"
                    onClick={() => box?.close()}
                >
                    <X size={18} aria-hidden="true" />
                </button>
            </header>
            <div class={styles.body}>{props.children}</div>
        </dialog>
    );
}
