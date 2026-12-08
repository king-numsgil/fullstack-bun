import { Title } from "@solidjs/meta";
import { createEffect, createSignal, Loading, Show, untrack } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { alert } from "@/styled-system/recipes";
import { location } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { NEW_NOTE, NoteEditor } from "../../_parts/note-editor.tsx";

/**
 * /spaces/:spaceId/edit/:noteId: the editor. `new` as the id is a new note (`?title=` from a
 * [[link]] to a note that does not exist yet, `?parent=` from "New child note"); its first
 * save changes the address to the note's own, and the editor stays as it is.
 */
export default function EditNotePage(props: RouteProps<"/spaces/:spaceId/edit/:noteId">) {
    // Each opening of the editor, as a key: a new one whenever the address names another note,
    // except the note this editor just created.
    let created: string | null = null;
    const [opening, setOpening] = createSignal({ noteId: props.params.noteId });
    createEffect(
        () => props.params.noteId,
        (noteId) => {
            if (noteId !== created && noteId !== untrack(opening).noteId) setOpening({ noteId });
        },
    );
    return (
        <Show when={opening()} keyed>
            {(open) =>
                open.noteId === NEW_NOTE ? (
                    <NewNote spaceId={props.params.spaceId} onCreated={(id) => (created = id)} />
                ) : (
                    <ExistingNote noteId={open.noteId} />
                )
            }
        </Show>
    );
}

function NewNote(props: { spaceId: string; onCreated: (id: string) => void }) {
    // Read once: the form keeps what was typed even if the address changes.
    const search = new URLSearchParams(location().search);
    // Checked by the server on save: a wrong one is refused there.
    const parent = search.get("parent");
    return (
        <>
            <Title>New note · numsgil.co</Title>
            <NoteEditor
                spaceId={props.spaceId}
                onCreated={props.onCreated}
                initial={{
                    title: search.get("title") ?? "",
                    body: "",
                    parentId: parent === "" ? null : parent,
                    tags: [],
                    properties: [],
                    visibility: "private",
                    sharedWith: [],
                    portrait: null,
                }}
            />
        </>
    );
}

function ExistingNote(props: { noteId: string }) {
    // Made outside the <Loading> that waits for it. Form reads it while it is built: under a
    // boundary that owns the query, that pending read made the boundary rebuild this
    // component, and with it a new query, forever (production only: dev's hot reloading
    // wraps components and hid it).
    const note = createLiveQuery(rpc, "notes.get", () => ({ noteId: props.noteId }));
    // Read in the JSX (a live query read elsewhere throws while it loads); the form starts
    // from it once, and later changes by others do not overwrite typing.
    return (
        <Loading fallback={<p>Loading…</p>}>
            <Form note={note()} />
        </Loading>
    );
}

function Form(props: { note: Awaited<ReturnType<typeof rpc.api.notes.get>> }) {
    const note = untrack(() => props.note);
    return (
        <Show
            when={note.canEdit && note.body !== null}
            fallback={
                <p id="note-edit-forbidden" class={alert({ tone: "warning" }).root} role="alert">
                    Only the space's owner and editors can change its notes.
                </p>
            }
        >
            <Title>Editing {note.title} · numsgil.co</Title>
            <NoteEditor
                spaceId={note.spaceId}
                noteId={note.id}
                initial={{
                    title: note.title,
                    body: note.body ?? "",
                    parentId: note.parentId,
                    tags: note.tags,
                    properties: note.properties,
                    visibility: note.visibility,
                    sharedWith: (note.sharedWith ?? []).map((person) => person.userId),
                    portrait: note.portrait,
                    version: note.version,
                }}
            />
        </Show>
    );
}
