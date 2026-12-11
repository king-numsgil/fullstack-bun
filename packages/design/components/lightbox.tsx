import { ChevronLeft, ChevronRight, ExternalLink, Info, X } from "@lucide/solid";
import { createEffect, createSignal, onCleanup, Show, type Element as SolidElement } from "solid-js";
import { css } from "@numsgil/design/css";
import { button } from "@numsgil/design/recipes";

/** One picture the lightbox shows. */
export interface LightboxImage {
    /** What it shows (the picture itself, sized to fit the screen). */
    src: string;
    alt: string;
    /** The original, opened in a new tab by the "Full size" button; none hides the button. */
    full?: string;
}

/** How far a swipe goes before it changes the picture, in CSS pixels. */
const SWIPE = 50;
/** How far a press may move and still be a tap (a click beside the picture closes). */
const TAP = 10;

const styles = {
    root: css({
        // The whole screen, whatever the platform's dialog margins.
        width: "[100vw]",
        height: "[100dvh]",
        maxWidth: "[none]",
        maxHeight: "[none]",
        margin: "0",
        padding: "0",
        border: "none",
        color: "fg",
        background: "scrim",
        // No pinch zoom, no scroll, no pull-to-refresh: touches are the lightbox's own (swipes).
        touchAction: "none",
        overscrollBehavior: "contain",
        opacity: "[0]",
        transitionProperty: "opacity, overlay, display",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        transitionBehavior: "allow-discrete",
        _backdrop: { background: "scrim" },
        "&[open]": { opacity: "[1]", _starting: { opacity: "[0]" } },
    }),
    layout: css({
        display: "grid",
        width: "full",
        height: "full",
        gridTemplateRows: "auto minmax(0, 1fr)",
    }),
    // With the info panel: beside the picture from md, under it on phones.
    body: css({
        display: "grid",
        minHeight: "0",
        gridTemplateRows: "minmax(0, 1fr)",
        "&[data-info]": {
            gridTemplateRows: "minmax(0, 1fr) minmax(0, auto)",
            md: { gridTemplateRows: "minmax(0, 1fr)", gridTemplateColumns: "minmax(0, 1fr) 22rem" },
        },
    }),
    bar: css({
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: "1",
        padding: "2",
        background: "surface",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    count: css({ marginInlineEnd: "auto", color: "muted", fontSize: "sm", paddingInline: "2" }),
    stage: css({
        position: "relative",
        display: "grid",
        // A definite cell: the picture's max-height (100%) then fits it. In an auto row, it
        // grew past the stage and, the stage being positioned, covered the info panel on phones.
        gridTemplateRows: "minmax(0, 1fr)",
        gridTemplateColumns: "minmax(0, 1fr)",
        placeItems: "center",
        minHeight: "0",
        padding: "2",
        userSelect: "none",
    }),
    image: css({
        maxWidth: "full",
        maxHeight: "full",
        objectFit: "contain",
        // Dragging the picture would start the browser's own drag, not a swipe.
        pointerEvents: "none",
    }),
    arrow: css({
        position: "absolute",
        insetBlockStart: "[50%]",
        transform: "translateY(-50%)",
        // Phones swipe: the arrows would hide the picture's edges.
        hideBelow: "md",
    }),
    info: css({
        overflowY: "auto",
        overscrollBehavior: "contain",
        // The panel scrolls with a finger even though the lightbox takes touches.
        touchAction: "pan-y",
        maxHeight: "[50dvh]",
        padding: "4",
        background: "surface",
        borderTopWidth: "thin",
        borderTopStyle: "solid",
        borderTopColor: "line",
        md: {
            maxHeight: "[none]",
            borderTopWidth: "[0]",
            borderInlineStartWidth: "thin",
            borderInlineStartStyle: "solid",
            borderInlineStartColor: "line",
        },
    }),
};

/**
 * Pictures over the whole screen, one at a time: arrows, the keyboard (Left, Right) or a
 * swipe move through `images`, Escape, the close button, a tap beside the picture or Android's
 * Back closes it (a modal `<dialog>`, which the platform closes on Back). "Full size" opens the
 * original in a new tab. While it is open, pinch zoom is off: touches only swipe.
 *
 * Controlled: `index` is the picture shown, null closed; `onIndex` asks for another (or
 * null to close). With `info`, an ⓘ button toggles a panel about the picture shown: beside
 * it on wide screens, under it on phones; it stays open from one picture to the next.
 *
 * ```tsx
 * const [shown, setShown] = createSignal<number | null>(null);
 * <Lightbox images={pictures} index={shown()} onIndex={setShown} info={(i) => <p>{captions[i]}</p>} />
 * ```
 */
export function Lightbox(props: {
    images: readonly LightboxImage[];
    index: number | null;
    onIndex: (index: number | null) => void;
    info?: (index: number) => SolidElement;
    /** The dialog's accessible name. Default "Picture". */
    label?: string;
    /** For tests and styles. */
    id?: string;
}) {
    let box: HTMLDialogElement | undefined;
    const [infoOpen, setInfoOpen] = createSignal(false);
    const count = () => props.images.length;
    const current = () => {
        const index = props.index;
        return index === null ? undefined : props.images[index];
    };

    createEffect(
        () => props.index !== null && current() !== undefined,
        (open) => {
            if (open && !box?.open) box?.showModal();
            if (!open && box?.open) box.close();
        },
    );

    function step(by: number) {
        const index = props.index;
        if (index === null || count() < 2) return;
        props.onIndex((index + by + count()) % count());
    }

    function onKeyDown(event: KeyboardEvent) {
        if (event.key === "ArrowRight") {
            event.preventDefault();
            step(1);
        } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            step(-1);
        }
    }

    // Swipes: one finger (or the mouse) across the picture. Two fingers are a pinch, refused.
    let start: { x: number; y: number; id: number } | null = null;
    function onPointerDown(event: PointerEvent) {
        if (!event.isPrimary) {
            start = null;
            return;
        }
        start = { x: event.clientX, y: event.clientY, id: event.pointerId };
        moved = false;
    }
    /** Whether the last press moved (a swipe, or a drag that was not one): its click is not a tap. */
    let moved = false;
    function onPointerUp(event: PointerEvent) {
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        start = null;
        moved = Math.hypot(dx, dy) > TAP;
        if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    }

    // A tap beside the picture closes, like a click on a backdrop. The picture takes no pointer
    // events (for swipes), so its box tells a tap on it from one beside it.
    let picture: HTMLImageElement | undefined;
    function onStageClick(event: MouseEvent) {
        if (moved || event.target !== event.currentTarget || !picture) return;
        const box = picture.getBoundingClientRect();
        const inside =
            event.clientX >= box.left &&
            event.clientX <= box.right &&
            event.clientY >= box.top &&
            event.clientY <= box.bottom;
        if (!inside) props.onIndex(null);
    }

    // Safari pinches through its own gesture events, which `touch-action` does not stop.
    const noGesture = (event: Event) => {
        if (box?.open) event.preventDefault();
    };
    const noPinch = (event: TouchEvent) => {
        if (box?.open && event.touches.length > 1) event.preventDefault();
    };
    document.addEventListener("gesturestart", noGesture);
    document.addEventListener("touchmove", noPinch, { passive: false });
    onCleanup(() => {
        document.removeEventListener("gesturestart", noGesture);
        document.removeEventListener("touchmove", noPinch);
    });

    return (
        <dialog
            ref={(element) => (box = element)}
            id={props.id}
            class={styles.root}
            closedby="any"
            aria-label={props.label ?? "Picture"}
            onClose={() => props.onIndex(null)}
            onKeyDown={onKeyDown}
        >
            <Show when={current()}>
                {(image) => (
                    <div class={styles.layout}>
                        <div class={styles.bar}>
                            <span class={styles.count} aria-live="polite">
                                <Show when={count() > 1}>
                                    {(props.index ?? 0) + 1} / {count()}
                                </Show>
                            </span>
                            <Show when={props.info}>
                                <button
                                    type="button"
                                    class={button({ tone: "ghost", size: "icon" })}
                                    aria-label="Information"
                                    title="Information"
                                    aria-pressed={infoOpen() ? "true" : "false"}
                                    data-lightbox="info"
                                    onClick={() => setInfoOpen((open) => !open)}
                                >
                                    <Info size={18} aria-hidden="true" />
                                </button>
                            </Show>
                            <Show when={image().full}>
                                {(full) => (
                                    <a
                                        class={button({ tone: "ghost", size: "icon" })}
                                        href={full()}
                                        target="_blank"
                                        rel="noopener"
                                        aria-label="Full size, in a new tab"
                                        title="Full size"
                                        data-lightbox="full"
                                    >
                                        <ExternalLink size={18} aria-hidden="true" />
                                    </a>
                                )}
                            </Show>
                            <button
                                type="button"
                                class={button({ tone: "ghost", size: "icon" })}
                                aria-label="Close"
                                title="Close"
                                data-lightbox="close"
                                onClick={() => props.onIndex(null)}
                            >
                                <X size={18} aria-hidden="true" />
                            </button>
                        </div>
                        <div class={styles.body} data-info={props.info && infoOpen() ? "" : undefined}>
                            <div
                                class={styles.stage}
                                onPointerDown={onPointerDown}
                                onPointerUp={onPointerUp}
                                onPointerCancel={() => (start = null)}
                                onClick={onStageClick}
                                data-lightbox="stage"
                            >
                                <img
                                    ref={(element) => (picture = element)}
                                    class={styles.image}
                                    src={image().src}
                                    alt={image().alt}
                                    draggable={false}
                                />
                                <Show when={count() > 1}>
                                    <button
                                        type="button"
                                        class={`${button({ tone: "ghost", size: "icon" })} ${styles.arrow} ${css({ insetInlineStart: "2" })}`}
                                        aria-label="Previous"
                                        data-lightbox="previous"
                                        onClick={() => step(-1)}
                                    >
                                        <ChevronLeft size={22} aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        class={`${button({ tone: "ghost", size: "icon" })} ${styles.arrow} ${css({ insetInlineEnd: "2" })}`}
                                        aria-label="Next"
                                        data-lightbox="next"
                                        onClick={() => step(1)}
                                    >
                                        <ChevronRight size={22} aria-hidden="true" />
                                    </button>
                                </Show>
                            </div>
                            <Show when={props.info && infoOpen() ? props.info : undefined}>
                                {(info) => (
                                    <section class={styles.info} aria-label="Information" data-lightbox="panel">
                                        {info()(props.index ?? 0)}
                                    </section>
                                )}
                            </Show>
                        </div>
                    </div>
                )}
            </Show>
        </dialog>
    );
}
