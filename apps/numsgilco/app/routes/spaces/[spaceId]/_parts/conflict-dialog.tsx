import { createEffect, Show } from "solid-js";
import { css } from "@/styled-system/css";
import { button, dialog } from "@/styled-system/recipes";
import { formatDate } from "@/app/format.ts";
import { DiffView } from "./diff-view.tsx";

/** Someone else's save, found when saving: the note as it now is, and who saved it when. */
export interface Conflict {
    version: number;
    title: string;
    body: string;
    savedBy: string | null;
    savedAt: Date | null;
}

const styles = {
    // Wider than the dialog's usual: the diff needs the room.
    wide: css({ width: "[min(56rem, 92vw)]", maxWidth: "[min(56rem, 92vw)]" }),
    text: css({ margin: "0" }),
    diff: css({ maxHeight: "[50vh]", overflowY: "auto" }),
    title: css({ margin: "0", fontSize: "sm" }),
};

/**
 * Shown when a save was refused because someone saved the note meanwhile. The diff is what
 * saving over theirs would change in their text. Nothing is lost by choosing: keeping on
 * editing leaves the editor as it was, and the history keeps every saved version.
 */
export function ConflictDialog(props: {
    conflict: Conflict | null;
    mine: { title: string; body: string };
    onOverwrite: (version: number) => void;
    onOpenTheirs: () => void;
    onKeepEditing: () => void;
}) {
    const d = dialog();
    let box: HTMLDialogElement | undefined;
    createEffect(
        () => props.conflict !== null,
        (open) => {
            if (open && !box?.open) box?.showModal();
            if (!open && box?.open) box.close();
        },
    );

    return (
        <dialog
            ref={(element) => (box = element)}
            id="note-conflict"
            class={`${d.root} ${styles.wide}`}
            aria-labelledby="note-conflict-title"
            onClose={() => props.conflict !== null && props.onKeepEditing()}
        >
            <Show when={props.conflict}>
                {(theirs) => (
                    <div class={d.content}>
                        <h2 id="note-conflict-title" class={d.title}>
                            Someone else saved this note
                        </h2>
                        <p class={styles.text}>
                            {theirs().savedBy ?? "Someone"} saved it
                            {theirs().savedAt ? ` on ${formatDate(theirs().savedAt as Date)}` : ""} while you were
                            editing. Saving yours replaces theirs (it stays in the history). Here is what yours would
                            change in their text:
                        </p>
                        <Show when={theirs().title !== props.mine.title}>
                            <p class={styles.title}>
                                Title: “{theirs().title}” → “{props.mine.title}”
                            </p>
                        </Show>
                        <div class={styles.diff}>
                            <DiffView id="note-conflict-diff" before={theirs().body} after={props.mine.body} />
                        </div>
                        <div class={d.actions}>
                            <button
                                type="button"
                                class={button({ tone: "ghost" })}
                                onClick={() => props.onKeepEditing()}
                            >
                                Keep editing
                            </button>
                            <button
                                id="note-conflict-theirs"
                                type="button"
                                class={button({ tone: "ghost" })}
                                onClick={() => props.onOpenTheirs()}
                            >
                                Discard mine, open theirs
                            </button>
                            <button
                                id="note-conflict-mine"
                                type="button"
                                class={button({ tone: "primary" })}
                                onClick={() => props.onOverwrite(theirs().version)}
                            >
                                Save mine over theirs
                            </button>
                        </div>
                    </div>
                )}
            </Show>
        </dialog>
    );
}
