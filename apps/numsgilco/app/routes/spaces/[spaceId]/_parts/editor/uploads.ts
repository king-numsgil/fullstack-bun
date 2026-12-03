// Images into the text: pasted, dropped, or chosen with the toolbar's button. Each goes on
// a line of its own. While it uploads, the text holds a placeholder (`![name](uploading:id)`,
// shown as "Uploading name…"), replaced by the image's Markdown when it is stored or removed
// if the upload fails, wherever editing has moved it meanwhile.
import { EditorView } from "@codemirror/view";
import { imageMarkdown, type Uploaded } from "@/app/upload.ts";

/** Uploads a file into the space; throws with a message for the person. */
export type UploadFn = (file: File) => Promise<Uploaded>;

/** Inserts `markdown` at `at` (default: the cursor) on a line of its own, and puts the cursor after it. */
export function insertBlock(view: EditorView, markdown: string, at = view.state.selection.main.head): void {
    const doc = view.state.doc;
    const before = doc.sliceString(Math.max(0, at - 2), at);
    const after = doc.sliceString(at, at + 2);
    const lead = at === 0 || before === "\n\n" ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const trail = at === doc.length || after === "\n\n" ? "" : after.startsWith("\n") ? "\n" : "\n\n";
    const insert = `${lead}${markdown}${trail}`;
    view.dispatch({
        changes: { from: at, insert },
        selection: { anchor: at + lead.length + markdown.length },
        scrollIntoView: true,
        userEvent: "input",
    });
}

/** Replaces the first occurrence of `text` in the document, if it is still there. */
function replaceText(view: EditorView, text: string, insert: string): void {
    const at = view.state.doc.toString().indexOf(text);
    if (at !== -1) {
        view.dispatch({ changes: { from: at, to: at + text.length, insert } });
    }
}

/** Uploads the images among `files` one after another, each placeholder first at `at`. */
export async function uploadInto(
    view: EditorView,
    files: readonly File[],
    upload: UploadFn,
    onError: (failure: unknown) => void,
    at = view.state.selection.main.head,
): Promise<void> {
    const placeholders = files.map((file) => {
        const name = file.name.replace(/[[\]\\]/g, "") || "image";
        return { file, text: `![${name}](uploading:${crypto.randomUUID()})` };
    });
    if (placeholders.length === 0) {
        return;
    }
    insertBlock(view, placeholders.map((p) => p.text).join("\n\n"), at);
    for (const { file, text } of placeholders) {
        try {
            replaceText(view, text, imageMarkdown(await upload(file)));
        } catch (failure) {
            replaceText(view, text, "");
            onError(failure);
        }
    }
}

const images = (list: FileList | null | undefined): File[] =>
    [...(list ?? [])].filter((file) => file.type.startsWith("image/"));

/**
 * Pasted or dropped image files go to `onImages`, with where they land (the cursor, or
 * where they were dropped); other pastes and drops are left to the editor.
 */
export function pasteAndDrop(onImages: (view: EditorView, files: File[], at: number) => void) {
    return EditorView.domEventHandlers({
        paste(event, view) {
            const files = images(event.clipboardData?.files);
            if (files.length === 0) return false;
            event.preventDefault();
            onImages(view, files, view.state.selection.main.head);
            return true;
        },
        drop(event, view) {
            const files = images(event.dataTransfer?.files);
            if (files.length === 0) return false;
            event.preventDefault();
            const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
            onImages(view, files, at);
            return true;
        },
    });
}
