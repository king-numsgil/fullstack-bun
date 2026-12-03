import { Title } from "@solidjs/meta";
import { Show, untrack } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { alert } from "@/styled-system/recipes";
import { NoteEditor } from "../../_parts/note-editor.tsx";
import type { load } from "./route.ts";

/** /spaces/:spaceId/edit/:noteId: the editor, filled with the note as it was when opened. */
export default function EditNotePage(props: RouteProps<"/spaces/:spaceId/edit/:noteId", ReturnType<typeof load>>) {
    // The form starts from the note once; later changes by others do not overwrite typing.
    const note = untrack(() => props.data());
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
