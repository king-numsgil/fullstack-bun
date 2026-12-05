import type { Element as SolidElement } from "solid-js";
import { button, menu } from "@numsgil/design/recipes";

/** Links and buttons in the menu, in order: what the arrow keys move between. */
const ITEMS = "a[href], button:not(:disabled)";

/**
 * A dropdown: a button that opens a list under it. The list is a `popover`, so the browser
 * shows it in the top layer and closes it on Escape or a click outside; following a link or
 * pressing a button in it closes it too. Up and Down move between its items, and focus
 * starts on the current one (`aria-current="page"`).
 *
 * `children` are the list's rows, styled with the `menu` recipe's slots:
 *
 * ```tsx
 * const m = menu();
 * <Menu id="space-switcher" trigger={<>Aldor <ChevronDown size={16} /></>} label="Switch space">
 *     <div class={m.heading}>Spaces</div>
 *     <a class={m.item} href="/spaces/1" aria-current="page">Aldor</a>
 *     <hr class={m.separator} />
 *     <a class={m.item} href="/">All spaces</a>
 * </Menu>
 * ```
 */
export function Menu(props: {
    /** The list's id; the button's is `<id>-button`. */
    id: string;
    /** What the button shows. */
    trigger: SolidElement;
    /** The button's accessible name, when `trigger` is not text alone. */
    label?: string;
    /** The button's classes (default: a small ghost button). */
    class?: string;
    /** Which edge of the button the list lines up with. */
    align?: "start" | "end";
    children?: SolidElement;
}) {
    let list: HTMLDivElement | undefined;
    let trigger: HTMLButtonElement | undefined;

    /** Under the button, before it shows (popovers start centered: no flash there). */
    function place() {
        if (!list || !trigger) return;
        const at = trigger.getBoundingClientRect();
        list.style.top = `${at.bottom + 4}px`;
        list.style.left = props.align === "end" ? `${at.right}px` : `${at.left}px`;
    }

    /** Once shown, its width is known: lined up, then kept inside the window. */
    function settle() {
        if (!list || !trigger) return;
        const at = trigger.getBoundingClientRect();
        const wanted = props.align === "end" ? at.right - list.offsetWidth : at.left;
        list.style.left = `${Math.max(8, Math.min(wanted, window.innerWidth - list.offsetWidth - 8))}px`;
        const items = [...list.querySelectorAll<HTMLElement>(ITEMS)];
        (items.find((item) => item.getAttribute("aria-current") === "page") ?? items[0])?.focus();
    }

    function onKeyDown(event: KeyboardEvent) {
        if (!list || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        const items = [...list.querySelectorAll<HTMLElement>(ITEMS)];
        if (items.length === 0) return;
        event.preventDefault();
        const at = items.indexOf(document.activeElement as HTMLElement);
        const step = event.key === "ArrowDown" ? 1 : -1;
        items[(at + step + items.length) % items.length]?.focus();
    }

    return (
        <>
            <button
                ref={(element) => (trigger = element)}
                id={`${props.id}-button`}
                type="button"
                class={props.class ?? button({ tone: "ghost", size: "sm" })}
                popovertarget={props.id}
                aria-haspopup="true"
                aria-label={props.label}
            >
                {props.trigger}
            </button>
            <div
                ref={(element) => (list = element)}
                id={props.id}
                popover="auto"
                class={menu().root}
                onBeforeToggle={(event) => {
                    if (event.newState === "open") place();
                }}
                onToggle={(event) => {
                    if (event.newState === "open") settle();
                }}
                onKeyDown={onKeyDown}
                onClick={(event) => {
                    if (event.target instanceof Element && event.target.closest(ITEMS)) {
                        list?.hidePopover();
                    }
                }}
            >
                {props.children}
            </div>
        </>
    );
}
