import { createMemo, createSignal, onCleanup, Show } from "solid-js";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { alert, bareButton, button } from "@/styled-system/recipes";
import { RpcError } from "@numsgil/framework/errors";
import { messageFor } from "@/app/errors.ts";
import { navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { uploadFile, type Portrait } from "@/app/upload.ts";
import { EditorRail, FileButton, type Property, type Visibility } from "./editor-rail.tsx";
import { ConflictDialog, type Conflict } from "./conflict-dialog.tsx";
import { InsertMenu } from "./insert-menu.tsx";
import { MarkdownEditor, type MarkdownEditorApi } from "./editor/markdown-editor.tsx";
import { NoteBody } from "./note-body.tsx";
import { placesFor } from "./places.ts";
import { railStyles } from "./rail-styles.ts";

export type { Visibility } from "./editor-rail.tsx";

/** What the form edits: the fields `notes.create` and `notes.update` take, the portrait whole. */
export interface EditorFields {
    title: string;
    body: string;
    parentId: string | null;
    tags: string[];
    properties: Property[];
    visibility: Visibility;
    sharedWith: number[];
    portrait: Portrait | null;
    /** The note's version when the editor opened (none for a new note): a save from it catches saves since. */
    version?: number;
}

type Mode = "write" | "split" | "preview";
const MODES: { value: Mode; label: string }[] = [
    { value: "write", label: "Write" },
    { value: "split", label: "Split" },
    { value: "preview", label: "Preview" },
];
const MODE_KEY = "numsgil.editor.mode";

const styles = {
    form: css({ display: "grid", gap: "4" }),
    // The title as the page will show it: big, in the serif, no box around it.
    title: css({
        textStyle: "title",
        fontSize: "4xl",
        width: "full",
        background: "transparent",
        borderColor: "transparent",
        paddingInline: "0",
        _focus: { borderColor: "transparent", boxShadow: "marker", paddingInlineStart: "3" },
    }),
    spacer: css({ flexGrow: "1" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
    main: css({ display: "grid", gap: "3", minWidth: "0", containerType: "inline-size" }),
    modes: css({
        display: "inline-flex",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        "& > button": { paddingInline: "3", paddingBlock: "1", color: "muted", fontSize: "sm" },
        "& > button[aria-pressed=true]": { color: "accent.ink", backgroundColor: "accent" },
    }),
    panes: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "minmax(0, 1fr)",
        alignItems: "start",
        // Side by side once the text column itself is wide enough (it shares the page with the
        // sidebar and the rail, so the viewport's width says little).
        "@container (min-width: 48rem)": {
            "&[data-mode=split]": { gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" },
        },
        "&[data-mode=write] > [data-pane=preview]": { display: "none" },
        "&[data-mode=preview] > [data-pane=source]": { display: "none" },
    }),
    preview: css({ minHeight: "24", minWidth: "0" }),
};

function storedMode(): Mode {
    const stored = localStorage.getItem(MODE_KEY);
    return stored === "write" || stored === "preview" ? stored : "split";
}

/**
 * The note editor, for a new note (no `noteId`) or an existing one: laid out like the note's
 * page, the text on the left and the rail on the right. The text is a CodeMirror editor
 * with live preview; the Preview pane is the server's rendering, exactly what readers see.
 */
export function NoteEditor(props: { spaceId: string; noteId?: string; initial: EditorFields }) {
    const tree = createLiveQuery(rpc, "notes.tree", () => ({ spaceId: props.spaceId }));
    const members = createLiveQuery(rpc, "spaces.members.list", () => ({ spaceId: props.spaceId }));

    const [title, setTitle] = createSignal(props.initial.title);
    const [body, setBody] = createSignal(props.initial.body);
    const [parentId, setParentId] = createSignal(props.initial.parentId);
    const [tags, setTags] = createSignal(props.initial.tags);
    const [pendingTag, setPendingTag] = createSignal("");
    const [properties, setProperties] = createSignal(props.initial.properties);
    const [visibility, setVisibility] = createSignal(props.initial.visibility);
    const [sharedWith, setSharedWith] = createSignal<ReadonlySet<number>>(new Set(props.initial.sharedWith));
    const [portrait, setPortrait] = createSignal(props.initial.portrait);
    const [mode, setMode] = createSignal<Mode>(storedMode());
    const [preview, setPreview] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    const [uploadingPortrait, setUploadingPortrait] = createSignal(false);
    const [uploadingText, setUploadingText] = createSignal(0);
    // The version this edit started from; moved forward only when saving over someone else's on purpose.
    const [baseVersion, setBaseVersion] = createSignal(props.initial.version);
    const [conflict, setConflict] = createSignal<Conflict | null>(null);
    let editor: MarkdownEditorApi | undefined;
    let form: HTMLFormElement | undefined;

    const titles = createMemo(() => tree().map((note) => note.title));
    const tagSuggestions = createMemo(() => [...new Set(tree().flatMap((note) => note.tags))].sort());
    const places = createMemo(() => placesFor(tree(), props.noteId));
    const readers = () => members().filter((member) => member.role === "reader");
    const uploading = () => uploadingPortrait() || uploadingText() > 0;

    function chooseMode(next: Mode) {
        setMode(next);
        localStorage.setItem(MODE_KEY, next);
        if (next !== "write") refreshPreview(0);
    }

    /** Uploads the image chosen in a file input; the input is emptied so the same file can be chosen again. */
    async function uploadPortrait(input: HTMLInputElement) {
        const file = input.files?.[0];
        input.value = "";
        if (!file) return;
        setUploadingPortrait(true);
        setError(null);
        try {
            setPortrait(await uploadFile(props.spaceId, file, { imagesOnly: true }));
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setUploadingPortrait(false);
        }
    }

    function insertChosen(input: HTMLInputElement) {
        const files = [...(input.files ?? [])];
        input.value = "";
        setError(null);
        editor?.insertFiles(files);
    }

    // The preview follows the text, a moment after typing stops.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest = 0;
    function refreshPreview(delay: number) {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            const call = ++latest;
            try {
                const html = await rpc.api.notes.preview({
                    spaceId: props.spaceId,
                    body: body(),
                    noteId: props.noteId ?? null,
                });
                if (call === latest) setPreview(html);
            } catch {
                // The last good preview stays.
            }
        }, delay);
    }
    refreshPreview(0);
    onCleanup(() => clearTimeout(timer));

    function fields() {
        return {
            title: title(),
            body: body(),
            parentId: parentId(),
            tags: [...tags(), pendingTag()],
            properties: properties(),
            visibility: visibility(),
            sharedWith: [...sharedWith()],
            portraitId: portrait()?.id ?? null,
        };
    }

    /**
     * Saves. `from`: the version to save over, when it is not the one the edit started from
     * (saving over someone else's on purpose). Passed in rather than read back from the
     * signal just set: Solid batches writes, so a read in the same moment sees the old value.
     */
    async function save(from = baseVersion()) {
        if (busy() || uploading()) return;
        setBusy(true);
        setError(null);
        try {
            const saved =
                props.noteId === undefined
                    ? await rpc.api.notes.create({ spaceId: props.spaceId, fields: fields() })
                    : await rpc.api.notes.update({ noteId: props.noteId, fields: fields(), baseVersion: from });
            navigate(`/spaces/${props.spaceId}/notes/${saved.id}`);
        } catch (failure) {
            const found = props.noteId === undefined ? null : await someoneElsesSave(props.noteId, failure, from);
            if (found) setConflict(found);
            else setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    /**
     * A refused save that someone else's save explains: the note as they left it. CONFLICT
     * also means a title already taken, so it is the version, not the message, that tells.
     */
    async function someoneElsesSave(
        noteId: string,
        failure: unknown,
        from: number | undefined,
    ): Promise<Conflict | null> {
        if (!(failure instanceof RpcError) || failure.code !== "CONFLICT" || from === undefined) return null;
        try {
            const latest = await rpc.api.notes.get({ noteId });
            if (latest.version === from) return null;
            const history = await rpc.api.notes.history.list({ noteId });
            const last = history.versions[0];
            return {
                version: latest.version,
                title: latest.title,
                body: latest.body ?? "",
                savedBy: last?.savedBy ?? null,
                savedAt: last ? new Date(last.savedAt) : null,
            };
        } catch {
            return null;
        }
    }

    async function remove() {
        if (
            props.noteId === undefined ||
            !confirm(
                `Delete "${props.initial.title}"? It goes to the space's trash for 30 days; the notes inside it move to the top.`,
            )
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
        <form
            id="note-editor"
            ref={(element) => (form = element)}
            class={styles.form}
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
            onKeyDown={(event) => {
                // Ctrl+S / Cmd+S saves, from anywhere in the form, the text included.
                if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    form?.requestSubmit();
                }
            }}
        >
            <input
                id="note-title-input"
                class={styles.title}
                aria-label="Title"
                placeholder="Title"
                required
                value={title()}
                onInput={(event) => setTitle(event.currentTarget.value)}
            />
            {/* Sticky under the app's bar: the view, inserting, and saving stay in reach. */}
            <div class={railStyles.editorBar} role="toolbar" aria-label="Editor">
                <div class={styles.modes} role="group" aria-label="View">
                    {MODES.map((option) => (
                        <button
                            type="button"
                            class={bareButton()}
                            aria-pressed={mode() === option.value ? "true" : "false"}
                            onClick={() => chooseMode(option.value)}
                        >
                            {option.label}
                        </button>
                    ))}
                </div>
                <InsertMenu onPick={(snippet) => editor?.insertSnippet(snippet)} />
                <FileButton
                    id="note-attach-input"
                    label="Attach…"
                    tone="ghost"
                    multiple
                    disabled={false}
                    onFile={insertChosen}
                />
                <span class={styles.spacer} />
                <button type="button" class={button({ tone: "ghost", size: "sm" })} onClick={cancel}>
                    Cancel
                </button>
                <button
                    id="note-save"
                    type="submit"
                    class={button({ tone: "primary", size: "sm" })}
                    disabled={busy() || uploading()}
                    title="Ctrl+S"
                >
                    {uploading() ? "Uploading…" : "Save"}
                </button>
            </div>
            <Show
                when={
                    props.noteId !== undefined &&
                    title().trim() !== "" &&
                    title().trim().toLowerCase() !== props.initial.title.toLowerCase()
                }
            >
                <p id="note-rename-hint" class={styles.hint}>
                    Links to “{props.initial.title}” in this space will follow the new title.
                </p>
            </Show>
            <Show when={error()}>
                <p id="note-editor-error" class={alert().root} role="alert">
                    {error()}
                </p>
            </Show>
            <div class={railStyles.columns}>
                <div class={styles.main}>
                    <div class={styles.panes} data-mode={mode()}>
                        <div data-pane="source">
                            <MarkdownEditor
                                id="note-body-input"
                                initial={props.initial.body}
                                titles={titles()}
                                tags={tagSuggestions()}
                                onChange={(text) => {
                                    setBody(text);
                                    if (mode() !== "write") refreshPreview(300);
                                }}
                                upload={(file) => uploadFile(props.spaceId, file)}
                                onUploading={setUploadingText}
                                onError={(failure) => setError(messageFor(failure))}
                                api={(api) => (editor = api)}
                            />
                            {/* The text as it stands, for the form and for tests. */}
                            <input type="hidden" id="note-body-value" value={body()} />
                        </div>
                        <section class={styles.preview} data-pane="preview" aria-label="Preview">
                            <NoteBody id="note-preview" html={preview()} />
                        </section>
                    </div>
                </div>
                <EditorRail
                    portrait={portrait()}
                    setPortrait={setPortrait}
                    uploadPortrait={(input) => void uploadPortrait(input)}
                    uploading={uploadingPortrait()}
                    properties={properties()}
                    setProperties={setProperties}
                    tags={tags()}
                    setTags={setTags}
                    pendingTag={pendingTag()}
                    setPendingTag={setPendingTag}
                    tagSuggestions={tagSuggestions()}
                    parentId={parentId()}
                    setParentId={setParentId}
                    places={places()}
                    visibility={visibility()}
                    setVisibility={setVisibility}
                    sharedWith={sharedWith()}
                    setSharedWith={setSharedWith}
                    readers={readers()}
                    onDelete={props.noteId === undefined ? undefined : () => void remove()}
                />
            </div>
            <ConflictDialog
                conflict={conflict()}
                mine={{ title: title(), body: body() }}
                onKeepEditing={() => setConflict(null)}
                onOpenTheirs={() => {
                    setConflict(null);
                    cancel();
                }}
                onOverwrite={(version) => {
                    // Saving over theirs, knowingly: from the version they left.
                    setBaseVersion(version);
                    setConflict(null);
                    void save(version);
                }}
            />
        </form>
    );
}
