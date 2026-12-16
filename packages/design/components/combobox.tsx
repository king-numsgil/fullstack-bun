import { ChevronDown } from "@lucide/solid";
import { createSignal, For, Show } from "solid-js";
import { combobox, menu } from "@numsgil/design/recipes";
import { noAutofill } from "../autofill.ts";

/** Typing waits this long for the next key before asking for options. */
const DEBOUNCE_MS = 150;

/** A row of the open list: the "none" choice, or an option. */
type Row<T> = { none: true } | { none: false; item: T };

/**
 * A searchable select: a control drawn like a `<select>` that opens a list under it with a
 * search field. The list comes from `options(text)`, asked with `""` when it opens (what to
 * offer before anything is typed) and again as the field is typed in; an answer that arrives
 * after a newer question is dropped. Up and Down move along the list, Enter picks, Escape or a
 * click outside closes it (a `popover`, in the top layer like `Menu`'s). `none`, when given,
 * is a first row that clears the choice.
 *
 * ```tsx
 * <Combobox
 *     id="prompt-note"
 *     label="Prompt note"
 *     value={note()}
 *     placeholder="No note"
 *     none="No note"
 *     key={(n) => n.id}
 *     text={(n) => n.title}
 *     hint={(n) => n.spaceName}
 *     options={(text) => rpc.api.chat.projects.notes({ text })}
 *     onChange={(n) => link(n?.id ?? null)}
 * />
 * ```
 *
 * Ids: the control is `id`, the panel `<id>-list`, its field `<id>-search`; each option carries
 * `data-key`.
 */
export function Combobox<T>(props: {
    id: string;
    /** The control's accessible name (it shows only the value). */
    label: string;
    value: T | null;
    /** The control's text while nothing is chosen. */
    placeholder: string;
    key: (item: T) => string;
    /** An option's name, also the control's text once it is chosen. */
    text: (item: T) => string;
    /** A quiet second part at an option's end (where it comes from). */
    hint?: (item: T) => string;
    options: (text: string) => Promise<T[]> | T[];
    /** A first row that clears the choice, with this text. */
    none?: string;
    /** The search field's placeholder. */
    searchPlaceholder?: string;
    disabled?: boolean;
    onChange: (item: T | null) => void;
}) {
    const c = combobox();
    const m = menu();
    const [search, setSearch] = createSignal("");
    const [items, setItems] = createSignal<T[]>([]);
    const [loading, setLoading] = createSignal(false);
    const [failed, setFailed] = createSignal(false);
    const [active, setActive] = createSignal(0);
    let trigger: HTMLButtonElement | undefined;
    let panel: HTMLDivElement | undefined;
    let field: HTMLInputElement | undefined;
    let asked = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const rows = (): Row<T>[] => [
        ...(props.none !== undefined && search().trim() === "" ? [{ none: true as const }] : []),
        ...items().map((item) => ({ none: false as const, item })),
    ];
    const chosenKey = () => (props.value === null ? null : props.key(props.value));
    const rowId = (index: number) => `${props.id}-option-${index}`;

    async function ask(text: string) {
        const call = ++asked;
        setLoading(true);
        setFailed(false);
        try {
            const found = await props.options(text);
            if (call !== asked) return;
            setItems(found);
            setActive(0);
        } catch {
            if (call === asked) {
                setItems([]);
                setFailed(true);
            }
        } finally {
            if (call === asked) setLoading(false);
        }
    }

    function pick(row: Row<T> | undefined) {
        if (!row) return;
        props.onChange(row.none ? null : row.item);
        panel?.hidePopover();
    }

    /** Under the control, as wide as it (at least the panel's own minimum). */
    function place() {
        if (!panel || !trigger) return;
        const at = trigger.getBoundingClientRect();
        panel.style.top = `${at.bottom + 4}px`;
        panel.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - at.width - 8))}px`;
        panel.style.width = `${at.width}px`;
    }

    function onKeyDown(event: KeyboardEvent) {
        const count = rows().length;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (count === 0) return;
            const step = event.key === "ArrowDown" ? 1 : -1;
            const next = (active() + step + count) % count;
            setActive(next);
            document.getElementById(rowId(next))?.scrollIntoView({ block: "nearest" });
        } else if (event.key === "Enter") {
            event.preventDefault();
            pick(rows()[active()]);
        }
    }

    return (
        <>
            <button
                ref={(element) => (trigger = element)}
                id={props.id}
                type="button"
                class={c.trigger}
                popovertarget={`${props.id}-list`}
                aria-haspopup="listbox"
                aria-label={props.label}
                disabled={props.disabled}
            >
                <Show when={props.value} fallback={<span class={c.placeholder}>{props.placeholder}</span>}>
                    {(value) => <span class={c.value}>{props.text(value())}</span>}
                </Show>
                <ChevronDown size={16} aria-hidden="true" />
            </button>
            <div
                ref={(element) => (panel = element)}
                id={`${props.id}-list`}
                popover="auto"
                class={m.root}
                onBeforeToggle={(event) => {
                    if (event.newState !== "open") return;
                    place();
                    setSearch("");
                    if (field) field.value = "";
                    void ask("");
                }}
                onToggle={(event) => {
                    if (event.newState === "open") field?.focus();
                }}
            >
                <input
                    {...noAutofill}
                    ref={(element) => (field = element)}
                    id={`${props.id}-search`}
                    type="text"
                    class={c.search}
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={`${props.id}-options`}
                    aria-activedescendant={rows().length > 0 ? rowId(active()) : undefined}
                    aria-label={`Search: ${props.label}`}
                    placeholder={props.searchPlaceholder ?? "Search…"}
                    onInput={(event) => {
                        const text = event.currentTarget.value;
                        setSearch(text);
                        clearTimeout(timer);
                        timer = setTimeout(() => void ask(text.trim()), DEBOUNCE_MS);
                    }}
                    onKeyDown={onKeyDown}
                />
                <ul id={`${props.id}-options`} role="listbox" aria-label={props.label} class={c.list}>
                    <For each={rows()}>
                        {(row, index) => (
                            <li
                                id={rowId(index())}
                                role="option"
                                class={m.item}
                                aria-selected={index() === active() ? "true" : "false"}
                                aria-current={
                                    (row.none ? chosenKey() === null : chosenKey() === props.key(row.item))
                                        ? "true"
                                        : undefined
                                }
                                data-key={row.none ? "" : props.key(row.item)}
                                onPointerDown={(event) => event.preventDefault()}
                                onPointerMove={() => setActive(index())}
                                onClick={() => pick(row)}
                            >
                                {row.none ? props.none : props.text(row.item)}
                                <Show when={!row.none && props.hint}>
                                    {(hint) => <span class={m.hint}>{row.none ? "" : hint()(row.item)}</span>}
                                </Show>
                            </li>
                        )}
                    </For>
                </ul>
                <Show when={rows().length === 0}>
                    <p class={c.empty} role="status">
                        {loading() ? "Searching…" : failed() ? "Couldn't load the list." : "Nothing matches."}
                    </p>
                </Show>
            </div>
        </>
    );
}
