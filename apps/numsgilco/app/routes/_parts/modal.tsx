import { X } from "@lucide/solid";
import { onSettled, type Element as SolidElement } from "solid-js";
import { css } from "@/styled-system/css";
import { button, dialog } from "@/styled-system/recipes";

const styles = {
    root: css({
        width: "[min(36rem, calc(100vw - 1rem))]",
        maxWidth: "[none]",
        maxHeight: "[calc(100dvh - 2rem)]",
        overflowY: "auto",
        smDown: { width: "full", height: "full", maxHeight: "[100dvh]", margin: "0", borderWidth: "[0]" },
    }),
    head: css({
        position: "sticky",
        top: "0",
        zIndex: "sticky",
        display: "flex",
        alignItems: "center",
        gap: "3",
        paddingInline: "5",
        paddingBlock: "3",
        background: "surface",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    // Focused on opening: no ring.
    title: css({ margin: "0", flex: "1", fontSize: "xl", _focusVisible: { outline: "none" } }),
    body: css({ display: "grid", gap: "4", padding: "5" }),
};

/**
 * A modal dialog, shown while it is mounted: the caller renders it in a `<Show>` and unmounts it
 * from `onClose` (Escape, a click outside, the close button). Focus starts on its title.
 */
export function Modal(props: { id: string; title: string; onClose: () => void; children?: SolidElement }) {
    let box: HTMLDialogElement | undefined;
    let title: HTMLHeadingElement | undefined;
    onSettled(() => {
        if (box && !box.open) {
            box.showModal();
            title?.focus();
        }
    });
    return (
        <dialog
            ref={(element) => (box = element)}
            id={props.id}
            class={`${dialog().root} ${styles.root}`}
            closedby="any"
            aria-labelledby={`${props.id}-title`}
            onClose={() => props.onClose()}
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
