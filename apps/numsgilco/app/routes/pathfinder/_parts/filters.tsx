import { Funnel, X } from "@lucide/solid";
import { createMemo, For, Show, type Element as SolidElement } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button, dialog, field, tag } from "@/styled-system/recipes";

// The controls of a list's filters: chips for short lists (levels, schools, feat types), a
// select that adds tags for long ones (classes, domains...), all in a panel that slides in from
// the right, like the old app's drawer. The page keeps the values in its URL.

const styles = {
    chips: css({ display: "flex", flexWrap: "wrap", gap: "1.5" }),
    chip: css({
        "&[aria-pressed=true]": { background: "accent.soft", color: "fg" },
    }),
    // Spell levels: the cantrips on a row of their own, then 1 to 9 as a square, each chip
    // a finger's size (tapped at the table, on a phone).
    levels: css({
        display: "grid",
        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
        gap: "1.5",
        "& > :first-child": { gridColumn: "[1 / -1]" },
        "& > button": { justifyContent: "center", minHeight: "[2.75rem]", fontSize: "sm" },
    }),
    picked: css({
        display: "flex",
        flexWrap: "wrap",
        gap: "1",
        marginBlockStart: "1.5",
        "&:empty": { display: "none" },
    }),
    removable: css({ gap: "1", cursor: "pointer" }),
    active: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1.5" }),
    panel: css({
        position: "fixed",
        insetBlock: "0",
        insetInlineEnd: "0",
        insetInlineStart: "auto",
        margin: "0",
        width: "[min(24rem, 100vw)]",
        maxWidth: "[none]",
        height: "full",
        maxHeight: "[none]",
        overflowY: "auto",
        borderTopWidth: "thin",
        borderTopColor: "line",
        borderInlineStartWidth: "heavy",
        borderInlineStartColor: "accent",
        transform: "translateX(1rem)",
        "&[open]": { transform: "none", _starting: { transform: "translateX(1rem)" } },
    }),
    head: css({
        position: "sticky",
        top: "0",
        zIndex: "sticky",
        display: "flex",
        alignItems: "center",
        gap: "2",
        paddingInline: "5",
        paddingBlock: "3",
        background: "surface",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    // Focused on opening: no ring.
    title: css({ margin: "0", flex: "1", fontSize: "lg", _focusVisible: { outline: "none" } }),
    body: css({ display: "grid", gap: "5", padding: "5" }),
    count: css({
        textStyle: "mono",
        fontSize: "xs",
        background: "accent",
        color: "accent.ink",
        paddingInline: "1.5",
    }),
};

/** A labeled group of controls in the panel. */
export function FilterSection(props: { label: string; for?: string; children?: SolidElement }) {
    const f = field();
    return (
        <div class={f.root}>
            {props.for ? (
                <label class={f.label} for={props.for}>
                    {props.label}
                </label>
            ) : (
                <span class={f.label}>{props.label}</span>
            )}
            {props.children}
        </div>
    );
}

/**
 * Toggle chips, any number of them on: `options` as [value, label, class?]. They wrap, or with
 * `layout="levels"` (spell levels 0 to 9) the first fills a row and the rest make a 3×3 grid.
 */
export function Chips(props: {
    label: string;
    layout?: "wrap" | "levels";
    options: [value: string, label: string, tagClass?: string][];
    value: string[];
    onChange: (value: string[]) => void;
}) {
    return (
        <div class={props.layout === "levels" ? styles.levels : styles.chips} role="group" aria-label={props.label}>
            <For each={props.options}>
                {([value, label, tagClass]) => {
                    const on = () => props.value.includes(value);
                    return (
                        <button
                            type="button"
                            class={`${tagClass ?? tag({ tone: "muted" })} ${styles.chip}`}
                            aria-pressed={on() ? "true" : "false"}
                            onClick={() =>
                                props.onChange(on() ? props.value.filter((v) => v !== value) : [...props.value, value])
                            }
                        >
                            {label}
                        </button>
                    );
                }}
            </For>
        </div>
    );
}

/**
 * A long list to pick from: a select that adds the chosen option, then a tag for each one
 * picked, which removes it.
 */
export function PickList(props: {
    id: string;
    placeholder: string;
    options: { id: string; name: string }[];
    value: string[];
    onChange: (value: string[]) => void;
}) {
    const names = createMemo(() => new Map(props.options.map((option) => [option.id, option.name])));
    return (
        <>
            <select
                {...noAutofill}
                id={props.id}
                onChange={(event) => {
                    const picked = event.currentTarget.value;
                    event.currentTarget.value = "";
                    if (picked && !props.value.includes(picked)) props.onChange([...props.value, picked]);
                }}
            >
                <option value="">{props.placeholder}</option>
                <For each={props.options}>
                    {(option) => (
                        <option value={option.id} disabled={props.value.includes(option.id)}>
                            {option.name}
                        </option>
                    )}
                </For>
            </select>
            <div class={styles.picked}>
                <For each={props.value}>
                    {(id) => (
                        <button
                            type="button"
                            class={`${tag()} ${styles.removable}`}
                            aria-label={`Remove ${names().get(id) ?? id}`}
                            onClick={() => props.onChange(props.value.filter((v) => v !== id))}
                        >
                            {names().get(id) ?? id} <X size={12} aria-hidden="true" />
                        </button>
                    )}
                </For>
            </div>
        </>
    );
}

/** One filter that is on, as the list shows it outside the panel. */
export interface ActiveFilter {
    /** Unique among the chips (a parameter and a value). */
    key: string;
    label: string;
    remove: () => void;
}

/**
 * The filters that are on, beside the list: each a tag that removes itself, so changing one
 * needs no trip into the panel. Nothing when none is on.
 */
export function ActiveFilters(props: { filters: ActiveFilter[] }) {
    return (
        <Show when={props.filters.length > 0}>
            <div id="active-filters" class={styles.active} role="group" aria-label="Filters on">
                <For each={props.filters}>
                    {(filter) => (
                        <button
                            type="button"
                            class={`${tag()} ${styles.removable}`}
                            aria-label={`Remove the filter ${filter.label}`}
                            onClick={() => filter.remove()}
                        >
                            {filter.label} <X size={12} aria-hidden="true" />
                        </button>
                    )}
                </For>
            </div>
        </Show>
    );
}

/**
 * The Filters button (with how many filters are on) and the panel it opens. `onClear` empties
 * every filter.
 */
export function FiltersPanel(props: { id: string; active: number; onClear: () => void; children?: SolidElement }) {
    let panel: HTMLDialogElement | undefined;
    let title: HTMLHeadingElement | undefined;
    const d = dialog();
    return (
        <>
            <button
                id={`${props.id}-button`}
                type="button"
                class={props.active > 0 ? button({ tone: "primary" }) : button()}
                onClick={() => {
                    panel?.showModal();
                    // On the title, not "Clear all" (Chrome ignores `autofocus` on a dialog).
                    title?.focus();
                }}
            >
                <Funnel size={16} aria-hidden="true" /> Filters
                <Show when={props.active > 0}>
                    <span class={styles.count}>{props.active}</span>
                </Show>
            </button>
            <dialog
                ref={(element) => (panel = element)}
                id={props.id}
                class={`${d.root} ${styles.panel}`}
                closedby="any"
                aria-labelledby={`${props.id}-title`}
            >
                <header class={styles.head}>
                    <h2
                        ref={(element) => (title = element)}
                        id={`${props.id}-title`}
                        class={styles.title}
                        tabindex={-1}
                    >
                        Filters
                    </h2>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "sm" })}
                        disabled={props.active === 0}
                        onClick={() => props.onClear()}
                    >
                        Clear all
                    </button>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "icon" })}
                        aria-label="Close"
                        onClick={() => panel?.close()}
                    >
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>
                <div class={styles.body}>{props.children}</div>
            </dialog>
        </>
    );
}
