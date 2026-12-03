// Files into the text: pasted, dropped, or chosen with the toolbar's button. Each goes on
// a line of its own. While it uploads, the text holds a placeholder (`![name](uploading:id)`,
// shown as "Uploading name…"), replaced by the file's Markdown (`fileMarkdown`: an image,
// a text file shown as code, or a download link) when it is stored or removed if the
// upload fails, wherever editing has moved it meanwhile.
import { EditorView } from "@codemirror/view";
import { fileMarkdown, type Uploaded } from "@/app/upload.ts";
import { insertBlock } from "./insert.ts";

/** Uploads a file into the space; throws with a message for the person. */
export type UploadFn = (file: File) => Promise<Uploaded>;

/** Replaces the first occurrence of `text` in the document, if it is still there. */
function replaceText(view: EditorView, text: string, insert: string): void {
    const at = view.state.doc.toString().indexOf(text);
    if (at !== -1) {
        view.dispatch({ changes: { from: at, to: at + text.length, insert } });
    }
}

/** Uploads `files` one after another, each placeholder first at `at`. */
export async function uploadInto(
    view: EditorView,
    files: readonly File[],
    upload: UploadFn,
    onError: (failure: unknown) => void,
    at = view.state.selection.main.head,
): Promise<void> {
    const placeholders = files.map((file) => {
        const name = file.name.replace(/[[\]\\]/g, "") || "file";
        return { file, text: `![${name}](uploading:${crypto.randomUUID()})` };
    });
    if (placeholders.length === 0) {
        return;
    }
    insertBlock(view, placeholders.map((p) => p.text).join("\n\n"), { from: at });
    for (const { file, text } of placeholders) {
        try {
            replaceText(view, text, fileMarkdown(await upload(file)));
        } catch (failure) {
            replaceText(view, text, "");
            onError(failure);
        }
    }
}

/**
 * Pasted or dropped files go to `onFiles`, with where they land (the cursor, or where they
 * were dropped); pastes and drops of text are left to the editor.
 */
export function pasteAndDrop(onFiles: (view: EditorView, files: File[], at: number) => void) {
    return EditorView.domEventHandlers({
        paste(event, view) {
            const files = [...(event.clipboardData?.files ?? [])];
            if (files.length === 0) return false;
            event.preventDefault();
            onFiles(view, files, view.state.selection.main.head);
            return true;
        },
        drop(event, view) {
            const files = [...(event.dataTransfer?.files ?? [])];
            if (files.length === 0) return false;
            event.preventDefault();
            const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
            onFiles(view, files, at);
            return true;
        },
    });
}
