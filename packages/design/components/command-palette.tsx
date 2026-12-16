import { Search } from "@lucide/solid";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { css } from "@numsgil/design/css";
import { button, dialog, menu } from "@numsgil/design/recipes";
import { noAutofill } from "../autofill.ts";

/** One result: where it goes, and what it says. */
export interface PaletteItem {
    href: string;
    label: string;
    /** Quiet text after the label (a note's space, a spell's school). */
    hint?: string;
}

/** Results under a heading ("Spaces", "Spells"); empty groups are not shown. */
export interface PaletteGroup {
    title: string;
    items: PaletteItem[];
}

/** How long typing pauses before a search goes out. */
const DEBOUNCE_MS = 120;

const styles = {
    root: css({
        width: "[min(36rem, calc(100vw - 1rem))]",
        maxWidth: "[none]",
        marginBlockStart: "[12dvh]",
        maxHeight: "[76dvh]",
    }),
    box: css({ display: "grid", gridTemplateRows: "auto minmax(0, 1fr)", maxHeight: "[76dvh]" }),
    input: css({
        borderWidth: "[0]",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
        paddingBlock: "3",
        paddingInline: "4",
        fontSize: "md",
        background: "transparent",
        // Focus never leaves it while the palette is open: the inputs' focus marker (a green bar,
        // a green border) would only make the frame look lopsided.
        _focus: { outline: "none", boxShadow: "[none]", borderBottomColor: "line" },
    }),
    list: css({ display: "grid", alignContent: "start", gap: "0.5", padding: "1", overflowY: "auto" }),
    empty: css({ color: "muted", fontSize: "sm", margin: "0", padding: "3" }),
};

/**
 * Search everything from one box. Ctrl+K (⌘K on a Mac) or its button opens it, empty, showing
 * what `suggest` offers (Enter opens the first); typing asks
 * `search` (after a short pause; an answer to an older text is dropped); Up and Down move
 * through the results and Enter opens one through `go`, which a click does too. Escape or a
 * click outside closes it.
 *
 * It is a modal `<dialog>` in the `dialog` recipe's frame, with the `menu` recipe's rows. The
 * input is a combobox and the results a listbox, so a screen reader follows the selection
 * while focus stays in the input.
 */
export function CommandPalette(props: {
    search: (text: string) => Promise<PaletteGroup[]>;
    /** What it offers before anything is typed (recent places, shortcuts), asked on each opening. */
    suggest?: () => Promise<PaletteGroup[]>;
    go: (href: string) => void;
    placeholder?: string;
    /** The button's accessible name. */
    label?: string;
}) {
    const m = menu();
    let box: HTMLDialogElement | undefined;
    let input: HTMLInputElement | undefined;
    const [text, setText] = createSignal("");
    const [groups, setGroups] = createSignal<PaletteGroup[]>([]);
    const [selected, setSelected] = createSignal(0);
    const [searched, setSearched] = createSignal(false);
    const items = createMemo(() => groups().flatMap((group) => group.items));
    /** Each item's place in the flat list, for the keyboard and the ids. */
    const offsets = createMemo(() => {
        let at = 0;
        return groups().map((group) => {
            const start = at;
            at += group.items.length;
            return start;
        });
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    let asked = 0;

    /** The suggestions, for an empty box; an answer that comes after typing started is dropped. */
    async function showSuggestions() {
        const ask = ++asked;
        setGroups([]);
        setSelected(0);
        setSearched(false);
        if (!props.suggest) return;
        try {
            const found = await props.suggest();
            if (ask === asked) setGroups(found.filter((group) => group.items.length > 0));
        } catch {
            // No suggestions: the box still searches.
        }
    }

    function onInput(value: string) {
        setText(value);
        clearTimeout(timer);
        if (!value.trim()) {
            void showSuggestions();
            return;
        }
        timer = setTimeout(async () => {
            const ask = ++asked;
            try {
                const found = await props.search(value.trim());
                if (ask !== asked) return;
                setGroups(found.filter((group) => group.items.length > 0));
            } catch {
                if (ask !== asked) return;
                setGroups([]);
            }
            setSelected(0);
            setSearched(true);
        }, DEBOUNCE_MS);
    }

    /** Opens empty, on the suggestions: the last search, and any answer still on its way, are dropped. */
    function open() {
        if (!box || box.open) return;
        clearTimeout(timer);
        setText("");
        void showSuggestions();
        box.showModal();
        input?.focus();
    }

    function pick(item: PaletteItem | undefined) {
        if (!item) return;
        box?.close();
        props.go(item.href);
    }

    function onKeyDown(event: KeyboardEvent) {
        const count = items().length;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (count === 0) return;
            const step = event.key === "ArrowDown" ? 1 : -1;
            const next = (selected() + step + count) % count;
            setSelected(next);
            document.getElementById(`palette-option-${next}`)?.scrollIntoView({ block: "nearest" });
        } else if (event.key === "Enter") {
            event.preventDefault();
            pick(items()[selected()]);
        }
    }

    function onShortcut(event: KeyboardEvent) {
        // `key` is missing, whatever its type says, on the keydown Chrome sends when a
        // suggestion of an input's <datalist> (or autofill) is picked.
        const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
        if (key === "k" && (event.ctrlKey || event.metaKey) && !event.altKey) {
            event.preventDefault();
            open();
        }
    }
    document.addEventListener("keydown", onShortcut);
    onCleanup(() => {
        document.removeEventListener("keydown", onShortcut);
        clearTimeout(timer);
    });

    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

    return (
        <>
            <button
                id="palette-button"
                type="button"
                class={button({ tone: "ghost", size: "icon" })}
                aria-label={props.label ?? "Search"}
                title={`${props.label ?? "Search"} (${isMac ? "⌘K" : "Ctrl+K"})`}
                onClick={open}
            >
                <Search size={18} aria-hidden="true" />
            </button>
            <dialog
                ref={(element) => (box = element)}
                id="palette"
                class={`${dialog().root} ${styles.root}`}
                closedby="any"
                aria-label={props.label ?? "Search"}
            >
                <div class={styles.box}>
                    <input
                        {...noAutofill}
                        ref={(element) => (input = element)}
                        id="palette-input"
                        class={styles.input}
                        // Not type="search": its first Escape clears the text instead of closing.
                        type="text"
                        role="combobox"
                        aria-expanded={items().length > 0 ? "true" : "false"}
                        aria-controls="palette-results"
                        aria-activedescendant={items().length > 0 ? `palette-option-${selected()}` : undefined}
                        autocomplete="off"
                        spellcheck={false}
                        placeholder={props.placeholder ?? "Search…"}
                        value={text()}
                        onInput={(event) => onInput(event.currentTarget.value)}
                        onKeyDown={onKeyDown}
                    />
                    <div id="palette-results" class={styles.list} role="listbox" aria-label="Results">
                        <Show when={searched() && items().length === 0}>
                            <p class={styles.empty}>Nothing by that name.</p>
                        </Show>
                        <For each={groups()}>
                            {(group, groupIndex) => (
                                <div role="group" aria-label={group.title} class={css({ display: "grid", gap: "0.5" })}>
                                    <div class={m.heading} aria-hidden="true">
                                        {group.title}
                                    </div>
                                    <For each={group.items}>
                                        {(item, index) => {
                                            const at = () => offsets()[groupIndex()]! + index();
                                            return (
                                                <a
                                                    id={`palette-option-${at()}`}
                                                    class={m.item}
                                                    href={item.href}
                                                    role="option"
                                                    tabindex="-1"
                                                    aria-selected={selected() === at() ? "true" : "false"}
                                                    onMouseMove={() => setSelected(at())}
                                                    onClick={(event) => {
                                                        // A plain click goes through the app's router; a
                                                        // modified one (a new tab) is the browser's.
                                                        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                                                        event.preventDefault();
                                                        pick(item);
                                                    }}
                                                >
                                                    <span>{item.label}</span>
                                                    <Show when={item.hint}>
                                                        <span class={m.hint}>{item.hint}</span>
                                                    </Show>
                                                </a>
                                            );
                                        }}
                                    </For>
                                </div>
                            )}
                        </For>
                    </div>
                </div>
            </dialog>
        </>
    );
}
