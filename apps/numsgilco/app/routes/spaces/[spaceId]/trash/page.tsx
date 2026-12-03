import { Title } from "@solidjs/meta";
import { createSignal, For, Show } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { alert, button, panel } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { formatDate, formatDateTime } from "@/app/format.ts";
import { navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import type { load } from "./route.ts";

const styles = {
    page: css({ display: "grid", gap: "6" }),
    title: css({ margin: "0", fontSize: "3xl" }),
    hint: css({ color: "muted", margin: "0" }),
    list: css({ padding: "0", gap: "0" }),
    row: css({
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
        padding: "4",
        "& + &": { borderTopWidth: "thin", borderTopStyle: "solid", borderTopColor: "line" },
    }),
    name: css({ display: "grid", gap: "0.5" }),
    noteTitle: css({ fontWeight: "bold" }),
    meta: css({ color: "muted", fontSize: "sm" }),
    actions: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
};

/**
 * /spaces/:spaceId/trash: deleted notes, kept 30 days (owner and editors). Each comes back
 * as it was last saved, or goes for good.
 */
export default function TrashPage(props: RouteProps<"/spaces/:spaceId/trash", ReturnType<typeof load>>) {
    const notes = () => props.data();
    const [error, setError] = createSignal<string | null>(null);

    async function restore(noteId: string) {
        setError(null);
        try {
            const back = await rpc.api.trash.restore({ noteId });
            navigate(`/spaces/${back.spaceId}/notes/${back.id}`);
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    async function forget(noteId: string, title: string) {
        if (!confirm(`Delete "${title}" for good? Its history goes with it.`)) return;
        setError(null);
        try {
            await rpc.api.trash.forget({ noteId });
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    return (
        <div id="trash" class={styles.page}>
            <Title>Trash · numsgil.co</Title>
            <h2 class={styles.title}>Trash</h2>
            <p class={styles.hint}>Deleted notes stay here for 30 days, then they are gone for good.</p>
            <Show when={error()}>
                <p class={alert().root} role="alert">
                    {error()}
                </p>
            </Show>
            <Show
                when={notes().length > 0}
                fallback={
                    <p id="trash-empty" class={styles.hint}>
                        The trash is empty.
                    </p>
                }
            >
                <div class={`${panel()} ${styles.list}`}>
                    <For each={notes()}>
                        {(note) => (
                            <div class={styles.row} data-note={note.id}>
                                <div class={styles.name}>
                                    <span class={styles.noteTitle}>{note.title}</span>
                                    <span class={styles.meta}>
                                        Deleted {formatDateTime(new Date(note.deletedAt))}
                                        {note.deletedBy ? ` by ${note.deletedBy}` : ""} · gone for good on{" "}
                                        {formatDate(new Date(note.purgeAt))}
                                    </span>
                                </div>
                                {/* Ids and titles from the row itself: a live query read in a handler throws while it refetches. */}
                                <div class={styles.actions}>
                                    <button
                                        type="button"
                                        class={button({ tone: "primary", size: "sm" })}
                                        data-id={note.id}
                                        onClick={(event) => void restore(event.currentTarget.dataset.id ?? "")}
                                    >
                                        Restore
                                    </button>
                                    <button
                                        type="button"
                                        class={button({ tone: "danger", size: "sm" })}
                                        data-id={note.id}
                                        data-title={note.title}
                                        onClick={(event) =>
                                            void forget(
                                                event.currentTarget.dataset.id ?? "",
                                                event.currentTarget.dataset.title ?? "",
                                            )
                                        }
                                    >
                                        Delete for good
                                    </button>
                                </div>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}
