// The note's text editor: CodeMirror 6 with Markdown, live preview, [[link]] completion,
// search, and images pasted or dropped in. Solid owns nothing inside it: the view is made
// once, reports every change, and takes new note titles through an effect.
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { drawSelection, dropCursor, EditorView, keymap, placeholder } from "@codemirror/view";
import { createEffect, onCleanup } from "solid-js";
import type { Snippet } from "@/app/markdown/snippets.ts";
import { imageMarkdown, type Uploaded } from "@/app/upload.ts";
import { blockLines } from "./blocks.ts";
import { completeConstructs, completeLinks, completeQuery } from "./complete.ts";
import { livePreview, setNoteTitles } from "./live-preview.ts";
import { editorHighlighting, editorTheme } from "./theme.ts";
import { insertBlock, insertSnippet } from "./insert.ts";
import { pasteAndDrop, uploadInto, type UploadFn } from "./uploads.ts";

/** What the form around the editor can do to it. */
export interface MarkdownEditorApi {
    /** Uploads image files into the text at the cursor. */
    insertImages(files: File[]): void;
    /** Puts an uploaded image's Markdown at the cursor. */
    insertImage(image: Uploaded): void;
    /** An Insert menu template, at the cursor or around the selected lines. */
    insertSnippet(snippet: Snippet): void;
    focus(): void;
}

export function MarkdownEditor(props: {
    id: string;
    initial: string;
    /** The space's note titles, for completion and for marking links to missing notes. */
    titles: readonly string[];
    /** The space's tags, for completion in queries. */
    tags: readonly string[];
    onChange: (text: string) => void;
    upload: UploadFn;
    /** How many images are uploading, after each change. */
    onUploading: (count: number) => void;
    onError: (failure: unknown) => void;
    api?: (api: MarkdownEditorApi) => void;
}) {
    // A plain copy for CodeMirror's callbacks: a live query read outside tracking throws while it refetches.
    let titles: readonly string[] = [];
    let tags: readonly string[] = [];
    let pending = 0;
    let view: EditorView | undefined;

    function upload(target: EditorView, files: File[], at?: number) {
        pending += files.length;
        props.onUploading(pending);
        const done = () => {
            pending -= files.length;
            props.onUploading(pending);
        };
        uploadInto(target, files, props.upload, props.onError, at).then(done, done);
    }

    function mount(parent: HTMLDivElement) {
        view = new EditorView({
            parent,
            state: EditorState.create({
                doc: props.initial,
                extensions: [
                    history(),
                    drawSelection(),
                    dropCursor(),
                    EditorView.lineWrapping,
                    markdown({ base: markdownLanguage }),
                    editorHighlighting,
                    editorTheme,
                    livePreview,
                    blockLines,
                    search({ top: true }),
                    highlightSelectionMatches(),
                    autocompletion({
                        override: [completeLinks(() => titles), completeConstructs, completeQuery(() => tags)],
                        icons: false,
                    }),
                    // No Mod-s here: Ctrl+S bubbles to the form, which saves.
                    keymap.of([
                        ...completionKeymap,
                        ...searchKeymap,
                        ...historyKeymap,
                        ...defaultKeymap,
                        indentWithTab,
                    ]),
                    placeholder("Write here: Markdown, [[links]], $math$. Paste or drop images."),
                    EditorView.contentAttributes.of({ "aria-label": "Text", spellcheck: "true", autocapitalize: "on" }),
                    pasteAndDrop((target, files, at) => upload(target, files, at)),
                    EditorView.updateListener.of((update) => {
                        if (update.docChanged) props.onChange(update.state.doc.toString());
                    }),
                ],
            }),
        });
        if (titles.length > 0) {
            view.dispatch({ effects: setNoteTitles.of(new Set(titles.map((title) => title.toLowerCase()))) });
        }
        props.api?.({
            insertImages: (files) => view && upload(view, files),
            insertImage: (image) => view && insertBlock(view, imageMarkdown(image)),
            insertSnippet: (snippet) => view && insertSnippet(view, snippet),
            focus: () => view?.focus(),
        });
    }

    createEffect(
        () => [...props.titles],
        (list) => {
            titles = list;
            view?.dispatch({ effects: setNoteTitles.of(new Set(list.map((title) => title.toLowerCase()))) });
        },
    );
    createEffect(
        () => [...props.tags],
        (list) => {
            tags = list;
        },
    );
    onCleanup(() => view?.destroy());

    return <div id={props.id} ref={mount} />;
}
