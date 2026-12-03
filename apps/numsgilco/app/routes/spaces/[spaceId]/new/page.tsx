import { Title } from "@solidjs/meta";
import type { RouteProps } from "@numsgil/framework/router";
import { location } from "@/app/router.ts";
import { NoteEditor } from "../_parts/note-editor.tsx";

/**
 * /spaces/:spaceId/new: a new note. `?title=` comes from a [[link]] to a note that does
 * not exist yet, `?parent=` from "New note under it".
 */
export default function NewNotePage(props: RouteProps<"/spaces/:spaceId/new">) {
    // Read once: the form keeps what was typed even if the address changes.
    const search = new URLSearchParams(location().search);
    // Checked by the server on save: a wrong one is refused there.
    const parent = search.get("parent");
    return (
        <>
            <Title>New note · numsgil.co</Title>
            <NoteEditor
                spaceId={props.params.spaceId}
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
