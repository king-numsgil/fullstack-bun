import { css } from "@/styled-system/css";
import { bareButton, button } from "@/styled-system/recipes";
import { SNIPPETS, type Snippet } from "@/app/markdown/snippets.ts";

const GROUPS = ["Callouts", "Layout", "Other"] as const;

const styles = {
    // A popover: the browser shows it in the top layer and closes it on Escape or a click
    // outside. It opens under its button (placed on opening: popovers start centered).
    menu: css({
        margin: "0",
        inset: "auto",
        padding: "3",
        gap: "4",
        background: "raised",
        color: "fg",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        "&:popover-open": { display: "grid", gridTemplateColumns: "repeat(3, auto)" },
        "& h3": { textStyle: "label", color: "muted", margin: "0", marginBlockEnd: "1" },
    }),
    group: css({ display: "grid", alignContent: "start", gap: "0.5" }),
    item: css({
        textAlign: "start",
        justifyContent: "flex-start",
        paddingInline: "2",
        paddingBlock: "1",
        whiteSpace: "nowrap",
        _hover: { background: "accent.soft" },
        _focusVisible: { background: "accent.soft" },
    }),
};

/** The editor's Insert menu: a template for each construct (app/markdown/snippets.ts). */
export function InsertMenu(props: { onPick: (snippet: Snippet) => void }) {
    let menu: HTMLDivElement | undefined;
    let trigger: HTMLButtonElement | undefined;

    /** Under the button, before it shows (no flash in the middle of the screen). */
    function place() {
        if (!menu || !trigger) return;
        const at = trigger.getBoundingClientRect();
        menu.style.position = "fixed";
        menu.style.top = `${at.bottom + 4}px`;
        menu.style.left = `${at.left}px`;
    }

    /** Once shown, its width is known: kept inside the window. */
    function clamp() {
        if (!menu) return;
        const left = Number.parseFloat(menu.style.left);
        menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - menu.offsetWidth - 8))}px`;
    }

    return (
        <>
            <button
                ref={(element) => (trigger = element)}
                id="note-insert"
                type="button"
                class={button({ tone: "ghost", size: "sm" })}
                popovertarget="note-insert-menu"
                aria-haspopup="menu"
            >
                Insert ▾
            </button>
            <div
                ref={(element) => (menu = element)}
                id="note-insert-menu"
                popover="auto"
                class={styles.menu}
                onBeforeToggle={(event) => {
                    if (event.newState === "open") place();
                }}
                onToggle={(event) => {
                    if (event.newState === "open") clamp();
                }}
            >
                {GROUPS.map((group) => (
                    <section class={styles.group}>
                        <h3>{group}</h3>
                        {SNIPPETS.filter((snippet) => snippet.group === group).map((snippet) => (
                            <button
                                type="button"
                                class={`${bareButton()} ${styles.item}`}
                                onClick={() => {
                                    menu?.hidePopover();
                                    props.onPick(snippet);
                                }}
                            >
                                {snippet.label}
                            </button>
                        ))}
                    </section>
                ))}
            </div>
        </>
    );
}
