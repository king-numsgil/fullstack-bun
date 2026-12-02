import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { alert, button, field, panel } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { NoteBody } from "./note-body.tsx";

export type Visibility = "private" | "members" | "shared";

/** What the form edits: the same fields `notes.create` and `notes.update` take. */
export interface EditorFields {
    title: string;
    body: string;
    parentId: string | null;
    tags: string[];
    properties: { key: string; value: string }[];
    visibility: Visibility;
    sharedWith: number[];
}

const styles = {
    form: css({ display: "grid", gap: "4" }),
    row: css({
        display: "grid",
        gap: "3",
        gridTemplateColumns: "minmax(0, 1fr)",
        md: { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
    }),
    title: css({ fontSize: "2xl" }),
    shares: css({
        display: "flex",
        flexWrap: "wrap",
        gap: "3",
        "& label": { display: "inline-flex", alignItems: "center", gap: "1.5" },
    }),
    properties: css({ display: "grid", gap: "2" }),
    property: css({ display: "grid", gap: "2", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr) auto" }),
    panes: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "minmax(0, 1fr)",
        lg: { gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", alignItems: "start" },
    }),
    source: css({ textStyle: "mono", fontSize: "md", minHeight: "24", resize: "vertical", lineHeight: "relaxed" }),
    preview: css({ minHeight: "24" }),
    buttons: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    spacer: css({ flexGrow: "1" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

const VISIBILITY_OPTIONS: { value: Visibility; label: string }[] = [
    { value: "private", label: "Private: owner and editors" },
    { value: "members", label: "All members of the space" },
    { value: "shared", label: "Shared with some readers" },
];

/**
 * The notes a note can go inside, in tree order, each with its depth: every note but
 * `skip` and those below it (a note cannot move under itself).
 */
function placesFor<T extends { id: string; parentId: string | null }>(
    notes: T[],
    skip: string | undefined,
): { note: T; depth: number }[] {
    const ids = new Set(notes.map((note) => note.id));
    const byParent = new Map<string | null, T[]>();
    for (const note of notes) {
        const parent = note.parentId !== null && ids.has(note.parentId) ? note.parentId : null;
        const siblings = byParent.get(parent);
        if (siblings) siblings.push(note);
        else byParent.set(parent, [note]);
    }
    const places: { note: T; depth: number }[] = [];
    const visit = (parent: string | null, depth: number) => {
        for (const note of byParent.get(parent) ?? []) {
            if (note.id === skip) continue;
            places.push({ note, depth });
            visit(note.id, depth + 1);
        }
    };
    visit(null, 0);
    return places;
}

/** Indents an option by its depth (a select shows only text; capped so deep titles stay readable). */
const indent = (depth: number) => "   ".repeat(Math.min(depth, 10));

/**
 * The note editor, for a new note (no `noteId`) or an existing one. The preview is the
 * server's rendering, so it shows exactly what readers will see, links and math included.
 */
export function NoteEditor(props: { spaceId: string; noteId?: string; initial: EditorFields }) {
    const tree = createLiveQuery(rpc, "notes.tree", () => ({ spaceId: props.spaceId }));
    const members = createLiveQuery(rpc, "spaces.members.list", () => ({ spaceId: props.spaceId }));

    const [title, setTitle] = createSignal(props.initial.title);
    const [body, setBody] = createSignal(props.initial.body);
    const [parentId, setParentId] = createSignal(props.initial.parentId);
    const [tags, setTags] = createSignal(props.initial.tags.join(", "));
    const [properties, setProperties] = createSignal(props.initial.properties);
    const [visibility, setVisibility] = createSignal(props.initial.visibility);
    const [sharedWith, setSharedWith] = createSignal(new Set(props.initial.sharedWith));
    const [preview, setPreview] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    const f = field();

    // The preview follows the text, a moment after typing stops.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest = 0;
    function refreshPreview(delay: number) {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            const call = ++latest;
            try {
                const html = await rpc.api.notes.preview({ spaceId: props.spaceId, body: body() });
                if (call === latest) setPreview(html);
            } catch {
                // The last good preview stays.
            }
        }, delay);
    }
    refreshPreview(0);
    onCleanup(() => clearTimeout(timer));

    const parents = createMemo(() => placesFor(tree(), props.noteId));
    const readers = () => members().filter((member) => member.role === "reader");

    function fields(): EditorFields {
        return {
            title: title(),
            body: body(),
            parentId: parentId(),
            tags: tags().split(","),
            properties: properties(),
            visibility: visibility(),
            sharedWith: [...sharedWith()],
        };
    }

    async function save(event: SubmitEvent) {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const saved =
                props.noteId === undefined
                    ? await rpc.api.notes.create({ spaceId: props.spaceId, fields: fields() })
                    : await rpc.api.notes.update({ noteId: props.noteId, fields: fields() });
            navigate(`/spaces/${props.spaceId}/notes/${saved.id}`);
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    async function remove() {
        if (
            props.noteId === undefined ||
            !confirm(`Delete "${props.initial.title}"? The notes inside it move to the top.`)
        ) {
            return;
        }
        try {
            await rpc.api.notes.remove({ noteId: props.noteId });
            navigate(`/spaces/${props.spaceId}`);
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    function cancel() {
        navigate(
            props.noteId === undefined ? `/spaces/${props.spaceId}` : `/spaces/${props.spaceId}/notes/${props.noteId}`,
        );
    }

    return (
        <form id="note-editor" class={`${panel({ marker: "none" })} ${styles.form}`} onSubmit={save}>
            <div class={f.root}>
                <label class={f.label} for="note-title-input">
                    Title
                </label>
                <input
                    id="note-title-input"
                    class={styles.title}
                    required
                    value={title()}
                    onInput={(event) => setTitle(event.currentTarget.value)}
                />
            </div>
            <div class={styles.row}>
                <div class={f.root}>
                    <label class={f.label} for="note-parent">
                        Inside
                    </label>
                    <select
                        id="note-parent"
                        onChange={(event) =>
                            setParentId(event.currentTarget.value === "" ? null : event.currentTarget.value)
                        }
                    >
                        <option value="" selected={parentId() === null}>
                            (top of the space)
                        </option>
                        <For each={parents()}>
                            {(place) => (
                                <option value={place.note.id} selected={parentId() === place.note.id}>
                                    {indent(place.depth) + place.note.title}
                                </option>
                            )}
                        </For>
                    </select>
                </div>
                <div class={f.root}>
                    <label class={f.label} for="note-tags">
                        Tags
                    </label>
                    <input
                        id="note-tags"
                        placeholder="character, chapter 2…"
                        value={tags()}
                        onInput={(event) => setTags(event.currentTarget.value)}
                    />
                </div>
                <div class={f.root}>
                    <label class={f.label} for="note-visibility-input">
                        Who can read it
                    </label>
                    <select
                        id="note-visibility-input"
                        onChange={(event) => setVisibility(event.currentTarget.value as Visibility)}
                    >
                        <For each={VISIBILITY_OPTIONS}>
                            {(option) => (
                                <option value={option.value} selected={visibility() === option.value}>
                                    {option.label}
                                </option>
                            )}
                        </For>
                    </select>
                </div>
            </div>
            <Show when={visibility() === "shared"}>
                <fieldset id="note-shares" class={styles.shares}>
                    <legend class={f.label}>Shared with</legend>
                    <Show
                        when={readers().length > 0}
                        fallback={<p class={styles.hint}>This space has no readers yet: add some under Members.</p>}
                    >
                        <For each={readers()}>
                            {(reader) => (
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={sharedWith().has(reader.userId)}
                                        onChange={(event) => {
                                            const next = new Set(sharedWith());
                                            if (event.currentTarget.checked) next.add(reader.userId);
                                            else next.delete(reader.userId);
                                            setSharedWith(next);
                                        }}
                                    />
                                    {reader.username}
                                </label>
                            )}
                        </For>
                    </Show>
                </fieldset>
            </Show>
            <fieldset class={styles.properties}>
                <legend class={f.label}>Properties</legend>
                {/* By position (keyed={false}): typing in a row keeps its inputs, and focus. */}
                <For each={properties()} keyed={false}>
                    {(property, index) => (
                        <div class={styles.property}>
                            <input
                                aria-label="Name"
                                placeholder="Name"
                                value={property().key}
                                onInput={(event) => {
                                    const key = event.currentTarget.value;
                                    setProperties((list) => list.map((p, i) => (i === index ? { ...p, key } : p)));
                                }}
                            />
                            <input
                                aria-label="Value"
                                placeholder="Value"
                                value={property().value}
                                onInput={(event) => {
                                    const value = event.currentTarget.value;
                                    setProperties((list) => list.map((p, i) => (i === index ? { ...p, value } : p)));
                                }}
                            />
                            <button
                                type="button"
                                class={button({ tone: "ghost", size: "sm" })}
                                aria-label="Remove this property"
                                onClick={() => setProperties((list) => list.filter((_, i) => i !== index))}
                            >
                                Remove
                            </button>
                        </div>
                    )}
                </For>
                <div>
                    <button
                        id="note-add-property"
                        type="button"
                        class={button({ size: "sm" })}
                        onClick={() => setProperties((list) => [...list, { key: "", value: "" }])}
                    >
                        Add a property
                    </button>
                </div>
            </fieldset>
            <div class={styles.panes}>
                <div class={f.root}>
                    <label class={f.label} for="note-body-input">
                        Text · Markdown, [[links]], $math$
                    </label>
                    <textarea
                        id="note-body-input"
                        class={styles.source}
                        rows={24}
                        spellcheck
                        value={body()}
                        onInput={(event) => {
                            setBody(event.currentTarget.value);
                            refreshPreview(300);
                        }}
                    />
                </div>
                <section class={styles.preview} aria-label="Preview">
                    <span class={f.label}>Preview</span>
                    <NoteBody id="note-preview" html={preview()} />
                </section>
            </div>
            <Show when={error()}>
                <p id="note-editor-error" class={alert().root} role="alert">
                    {error()}
                </p>
            </Show>
            <div class={styles.buttons}>
                <button id="note-save" type="submit" class={button({ tone: "primary" })} disabled={busy()}>
                    Save
                </button>
                <button type="button" class={button({ tone: "ghost" })} onClick={cancel}>
                    Cancel
                </button>
                <span class={styles.spacer} />
                <Show when={props.noteId !== undefined}>
                    <button
                        id="note-delete"
                        type="button"
                        class={button({ tone: "danger" })}
                        onClick={() => void remove()}
                    >
                        Delete
                    </button>
                </Show>
            </div>
        </form>
    );
}
