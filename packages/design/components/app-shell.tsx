import { createSignal, onCleanup, type Element as SolidElement } from "solid-js";
import { css } from "@numsgil/design/css";
import { button } from "@numsgil/design/recipes";
import { MenuIcon } from "./icons.tsx";

const styles = {
    bar: css({
        position: "sticky",
        top: "0",
        zIndex: "sticky",
        display: "flex",
        alignItems: "center",
        gap: "3",
        height: "bar",
        paddingInline: "3",
        background: "surface",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
        md: { paddingInline: "4" },
    }),
    menu: css({ flexShrink: "0", md: { display: "none" } }),
    // On a narrow bar the brand gives way (clipped) rather than running under the actions.
    brand: css({ display: "flex", alignItems: "center", minWidth: "0", overflow: "hidden" }),
    actions: css({
        display: "flex",
        alignItems: "center",
        gap: "2",
        flexShrink: "0",
        marginInlineStart: "auto",
        whiteSpace: "nowrap",
    }),
    body: css({
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        md: { gridTemplateColumns: "var(--sizes-sidebar) minmax(0, 1fr)" },
    }),
    // Small screens: a drawer over the page, below the bar. From md: a sticky column.
    sidebar: css({
        position: "fixed",
        top: "bar",
        bottom: "0",
        left: "0",
        zIndex: "overlay",
        width: "sidebar",
        maxWidth: "full",
        overflowY: "auto",
        // It scrolls down, never sideways (a sub-pixel overflow would add a scroll bar).
        overflowX: "hidden",
        overscrollBehavior: "contain",
        // A thin bar, in the borders' color, on the sidebar's own background.
        scrollbarWidth: "thin",
        scrollbarColor: "[var(--colors-line) transparent]",
        background: "surface",
        borderRightWidth: "thin",
        borderRightStyle: "solid",
        borderRightColor: "line",
        transform: "translateX(-100%)",
        visibility: "hidden",
        transitionProperty: "transform, visibility",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        "&[data-open]": { transform: "none", visibility: "visible" },
        md: {
            position: "sticky",
            alignSelf: "start",
            height: "[calc(100dvh - var(--spacing-bar))]",
            zIndex: "base",
            transform: "none",
            visibility: "visible",
            transitionProperty: "none",
        },
    }),
    scrim: css({
        display: "none",
        position: "fixed",
        inset: "0",
        top: "bar",
        zIndex: "overlay",
        background: "scrim",
        "&[data-open]": { display: "block" },
        md: { "&[data-open]": { display: "none" } },
    }),
    main: css({ minWidth: "0", padding: "4", md: { padding: "6" } }),
};

/** The open drawer's state and its menu button, module-wide: a page holds one shell. */
const [open, setOpen] = createSignal(false);
let menuButton: HTMLButtonElement | undefined;
let sidebar: HTMLElement | undefined;

function show(next: boolean) {
    setOpen(next);
    if (next) {
        // Into the drawer, so the keyboard lands on its first link.
        sidebar?.querySelector<HTMLElement>("a[href], button, input")?.focus();
    }
}

/**
 * Brings the sidebar into view after a page changed what it shows (a filter): on small
 * screens it opens the drawer; from `md`, where the sidebar is always there, it does nothing.
 */
export function revealSidebar(): void {
    if (menuButton && getComputedStyle(menuButton).display !== "none") {
        show(true);
    }
}

/**
 * An app's frame: a top bar (the brand on the left, `actions` on the right, such as the
 * account and the theme toggle) over a sidebar and the page. The page takes the whole
 * width left by the sidebar; pages set their own reading widths.
 *
 * From the `md` breakpoint the sidebar is a column that stays in view while the page
 * scrolls. Below it, the sidebar hides behind a menu button in the bar and slides over the
 * page; following a link in it, the scrim, or Escape closes it.
 */
export function AppShell(props: {
    brand: SolidElement;
    actions?: SolidElement;
    /** The sidebar's content, usually a <nav> of `sidebarLink`s. */
    sidebar: SolidElement;
    children?: SolidElement;
}) {
    onCleanup(() => setOpen(false));

    function onKeyDown(event: KeyboardEvent) {
        if (event.key === "Escape" && open()) {
            setOpen(false);
            menuButton?.focus();
        }
    }
    document.addEventListener("keydown", onKeyDown);
    onCleanup(() => document.removeEventListener("keydown", onKeyDown));

    return (
        <>
            <header class={styles.bar}>
                <button
                    ref={(element) => (menuButton = element)}
                    type="button"
                    class={`${button({ tone: "ghost", size: "sm" })} ${styles.menu}`}
                    aria-label="Menu"
                    aria-expanded={open() ? "true" : "false"}
                    aria-controls="app-sidebar"
                    onClick={() => show(!open())}
                >
                    <MenuIcon />
                </button>
                <div class={styles.brand}>{props.brand}</div>
                <div class={styles.actions}>{props.actions}</div>
            </header>
            <div class={styles.body}>
                <div class={styles.scrim} data-open={open() ? "" : undefined} onClick={() => setOpen(false)} />
                <aside
                    ref={(element) => (sidebar = element)}
                    id="app-sidebar"
                    class={styles.sidebar}
                    data-open={open() ? "" : undefined}
                    onClick={(event) => {
                        // A link was followed: the page changes under the drawer, so close it.
                        if (event.target instanceof Element && event.target.closest("a[href]")) {
                            setOpen(false);
                        }
                    }}
                >
                    {props.sidebar}
                </aside>
                <main class={styles.main}>{props.children}</main>
            </div>
        </>
    );
}

/** A titled group of links in a sidebar. */
export function SidebarSection(props: { title?: string; children?: SolidElement }) {
    return (
        <section class={css({ display: "grid", gap: "0.5", paddingBlock: "3" })}>
            {props.title && (
                <h2
                    class={css({
                        textStyle: "label",
                        color: "muted",
                        margin: "0",
                        paddingInline: "3",
                        paddingBlockEnd: "1",
                        fontSize: "xs",
                    })}
                >
                    {props.title}
                </h2>
            )}
            {props.children}
        </section>
    );
}
