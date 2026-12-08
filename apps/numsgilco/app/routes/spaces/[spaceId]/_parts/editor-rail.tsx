import { For, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button, field, panel } from "@/styled-system/recipes";
import type { Portrait } from "@/app/upload.ts";
import { railStyles } from "./rail-styles.ts";
import { TagInput } from "./tag-input.tsx";

export type Visibility = "private" | "members" | "shared";
export type Property = { key: string; value: string };

const VISIBILITY_OPTIONS: { value: Visibility; label: string }[] = [
    { value: "private", label: "Private: owner and editors" },
    { value: "members", label: "All members of the space" },
    { value: "shared", label: "Shared with some readers" },
];

export const IMAGE_TYPES = "image/png,image/jpeg,image/gif,image/webp,image/avif";

const styles = {
    buttons: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    // The file input stays in the page (tests reach it) but its label is the button; the
    // label shows the input's focus (inset: buttons clip their outline).
    file: css({ srOnly: true }),
    fileButton: css({
        "&:has(:focus-visible)": {
            outlineStyle: "solid",
            outlineWidth: "[2px]",
            outlineColor: "accent",
            outlineOffset: "[-4px]",
        },
    }),
    property: css({ display: "grid", gap: "1.5", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr) auto" }),
    shares: css({
        display: "grid",
        gap: "1.5",
        border: "none",
        padding: "0",
        margin: "0",
        "& label": { display: "inline-flex", alignItems: "center", gap: "1.5" },
    }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

/** A label over a hidden file input: a button that opens the file picker. */
export function FileButton(props: {
    id: string;
    label: string;
    disabled: boolean;
    tone?: "ghost";
    /** The file picker's filter (`accept`); any file when absent. */
    accept?: string;
    multiple?: boolean;
    onFile: (input: HTMLInputElement) => void;
}) {
    const look = () => (props.tone === "ghost" ? button({ tone: "ghost", size: "sm" }) : button({ size: "sm" }));
    return (
        <label class={`${look()} ${styles.fileButton}`}>
            {props.label}
            <input
                id={props.id}
                type="file"
                accept={props.accept}
                multiple={props.multiple}
                class={styles.file}
                disabled={props.disabled}
                onChange={(event) => props.onFile(event.currentTarget)}
            />
        </label>
    );
}

/** The editor's rail: what the note's page shows beside the text, editable, in the same place. */
export function EditorRail(props: {
    portrait: Portrait | null;
    setPortrait: (image: Portrait | null) => void;
    uploadPortrait: (input: HTMLInputElement) => void;
    uploading: boolean;
    properties: Property[];
    setProperties: (update: (list: Property[]) => Property[]) => void;
    tags: string[];
    setTags: (tags: string[]) => void;
    pendingTag: string;
    setPendingTag: (text: string) => void;
    tagSuggestions: readonly string[];
    parentId: string | null;
    setParentId: (id: string | null) => void;
    places: { id: string; title: string; depth: number }[];
    visibility: Visibility;
    setVisibility: (visibility: Visibility) => void;
    sharedWith: ReadonlySet<number>;
    setSharedWith: (people: Set<number>) => void;
    readers: { userId: number; username: string }[];
    onDelete?: () => void;
}) {
    const f = field();
    /** Indents an option by its depth (a select shows only text; capped so deep titles stay readable). */
    const indent = (depth: number) => "   ".repeat(Math.min(depth, 10));

    return (
        <aside class={`${panel()} ${railStyles.rail} ${railStyles.railTopInEditor}`} aria-label="About this note">
            <Show when={props.portrait}>
                {(image) => <img id="note-portrait-preview" class={railStyles.portrait} src={image().url} alt="" />}
            </Show>
            {/* Without a portrait, one line: the label and its button side by side. */}
            <section data-inline={props.portrait ? undefined : ""}>
                <h3 class={f.label}>Portrait</h3>
                <div class={styles.buttons}>
                    <FileButton
                        id="note-portrait-input"
                        label={props.portrait ? "Replace…" : "Upload an image…"}
                        disabled={props.uploading}
                        accept={IMAGE_TYPES}
                        onFile={props.uploadPortrait}
                    />
                    <Show when={props.portrait}>
                        <button
                            id="note-portrait-remove"
                            type="button"
                            class={button({ tone: "ghost", size: "sm" })}
                            onClick={() => props.setPortrait(null)}
                        >
                            Remove
                        </button>
                    </Show>
                </div>
            </section>
            <section>
                <h3 class={f.label}>Properties</h3>
                {/* By position (keyed={false}): typing in a row keeps its inputs, and focus. */}
                <For each={props.properties} keyed={false}>
                    {(property, index) => (
                        <div class={styles.property}>
                            <input
                                {...noAutofill}
                                // Not "Name": Dashlane took it for the reader's name, whatever noAutofill says.
                                aria-label="Property"
                                placeholder="Property"
                                // Letters and digits (PROPERTY_NAME): saving checks it, and says which name is wrong.
                                title="Letters and digits, starting with a letter (like hitPoints)"
                                value={property().key}
                                onInput={(event) => {
                                    const key = event.currentTarget.value;
                                    props.setProperties((list) =>
                                        list.map((p, i) => (i === index ? { ...p, key } : p)),
                                    );
                                }}
                            />
                            <input
                                {...noAutofill}
                                aria-label="Value"
                                placeholder="Value"
                                value={property().value}
                                onInput={(event) => {
                                    const value = event.currentTarget.value;
                                    props.setProperties((list) =>
                                        list.map((p, i) => (i === index ? { ...p, value } : p)),
                                    );
                                }}
                            />
                            <button
                                type="button"
                                class={button({ tone: "ghost", size: "sm" })}
                                aria-label="Remove this property"
                                onClick={() => props.setProperties((list) => list.filter((_, i) => i !== index))}
                            >
                                ×
                            </button>
                        </div>
                    )}
                </For>
                <div>
                    <button
                        id="note-add-property"
                        type="button"
                        class={button({ tone: "ghost", size: "sm" })}
                        onClick={() => props.setProperties((list) => [...list, { key: "", value: "" }])}
                    >
                        Add a property
                    </button>
                </div>
            </section>
            <section>
                <h3 class={f.label}>Tags</h3>
                <TagInput
                    id="note-tags"
                    tags={props.tags}
                    setTags={props.setTags}
                    pending={props.pendingTag}
                    setPending={props.setPendingTag}
                    suggestions={props.tagSuggestions}
                />
            </section>
            <section>
                <label class={f.label} for="note-parent">
                    Parent
                </label>
                <select
                    {...noAutofill}
                    id="note-parent"
                    onChange={(event) =>
                        props.setParentId(event.currentTarget.value === "" ? null : event.currentTarget.value)
                    }
                >
                    <option value="" selected={props.parentId === null}>
                        (top of the space)
                    </option>
                    <For each={props.places}>
                        {(place) => (
                            <option value={place.id} selected={props.parentId === place.id}>
                                {indent(place.depth) + place.title}
                            </option>
                        )}
                    </For>
                </select>
            </section>
            <section>
                <label class={f.label} for="note-visibility-input">
                    Who can read it
                </label>
                <select
                    {...noAutofill}
                    id="note-visibility-input"
                    onChange={(event) => props.setVisibility(event.currentTarget.value as Visibility)}
                >
                    <For each={VISIBILITY_OPTIONS}>
                        {(option) => (
                            <option value={option.value} selected={props.visibility === option.value}>
                                {option.label}
                            </option>
                        )}
                    </For>
                </select>
                <Show when={props.visibility === "shared"}>
                    <fieldset id="note-shares" class={styles.shares}>
                        <legend class={f.label}>Shared with</legend>
                        <Show
                            when={props.readers.length > 0}
                            fallback={<p class={styles.hint}>This space has no readers yet: add some under Members.</p>}
                        >
                            <For each={props.readers}>
                                {(reader) => (
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={props.sharedWith.has(reader.userId)}
                                            onChange={(event) => {
                                                const next = new Set(props.sharedWith);
                                                if (event.currentTarget.checked) next.add(reader.userId);
                                                else next.delete(reader.userId);
                                                props.setSharedWith(next);
                                            }}
                                        />
                                        {reader.username}
                                    </label>
                                )}
                            </For>
                        </Show>
                    </fieldset>
                </Show>
            </section>
            <Show when={props.onDelete}>
                {(remove) => (
                    <section>
                        <div>
                            <button
                                id="note-delete"
                                type="button"
                                class={button({ tone: "danger", size: "sm" })}
                                onClick={() => remove()()}
                            >
                                Delete this note
                            </button>
                        </div>
                    </section>
                )}
            </Show>
        </aside>
    );
}
