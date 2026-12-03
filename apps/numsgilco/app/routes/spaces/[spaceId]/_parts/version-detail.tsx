import { createEffect, createSignal, For, Show } from "solid-js";
import { css } from "@/styled-system/css";
import { bareButton } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { rpc } from "@/app/rpc.ts";
import { DiffView } from "./diff-view.tsx";
import { NoteBody } from "./note-body.tsx";

type Mode = "changes" | "current" | "rendered";
const MODES: { value: Mode; label: string }[] = [
    { value: "changes", label: "What it changed" },
    { value: "current", label: "Compared with now" },
    { value: "rendered", label: "As it reads" },
];

const styles = {
    root: css({ display: "grid", gap: "3", minWidth: "0" }),
    modes: css({
        display: "inline-flex",
        justifySelf: "start",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
        "& > button": { paddingInline: "3", paddingBlock: "1", color: "muted", fontSize: "sm" },
        "& > button[aria-pressed=true]": { color: "accent.ink", backgroundColor: "accent" },
    }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

interface Loaded {
    body: string;
    html: string;
    title: string;
    /** What it is compared with: the version before it, or the note now. */
    other: { body: string; title: string } | null;
}

/**
 * One version of a note: what that save changed (against the version before it, or nothing
 * before it when it is the oldest kept), how it differs from the note now, or how it reads.
 */
export function VersionDetail(props: { noteId: string; version: number; previous: number | null; current: number }) {
    const [mode, setMode] = createSignal<Mode>("changes");
    const [loaded, setLoaded] = createSignal<Loaded | null>(null);
    const [error, setError] = createSignal<string | null>(null);
    let latest = 0;

    createEffect(
        () => ({ version: props.version, previous: props.previous, current: props.current, mode: mode() }),
        (wanted) => {
            const call = ++latest;
            const against =
                wanted.mode === "current" ? wanted.current : wanted.mode === "changes" ? wanted.previous : null;
            void (async () => {
                try {
                    const [shown, other] = await Promise.all([
                        rpc.api.notes.history.get({ noteId: props.noteId, version: wanted.version }),
                        against === null || against === wanted.version
                            ? Promise.resolve(null)
                            : rpc.api.notes.history.get({ noteId: props.noteId, version: against }),
                    ]);
                    if (call !== latest) return;
                    setError(null);
                    setLoaded({
                        body: shown.body,
                        html: shown.html,
                        title: shown.title,
                        other: other
                            ? { body: other.body, title: other.title }
                            : against === wanted.version
                              ? { body: shown.body, title: shown.title }
                              : null,
                    });
                } catch (failure) {
                    if (call === latest) setError(messageFor(failure));
                }
            })();
        },
    );

    return (
        <div id="version-detail" class={styles.root}>
            <div class={styles.modes} role="group" aria-label="Show">
                <For each={MODES}>
                    {(option) => (
                        <button
                            type="button"
                            class={bareButton()}
                            aria-pressed={mode() === option.value ? "true" : "false"}
                            onClick={() => setMode(option.value)}
                        >
                            {option.label}
                        </button>
                    )}
                </For>
            </div>
            <Show when={error()}>
                <p class={styles.hint} role="alert">
                    {error()}
                </p>
            </Show>
            <Show when={loaded()}>
                {(data) => (
                    <Show when={mode() !== "rendered"} fallback={<NoteBody id="version-rendered" html={data().html} />}>
                        <Show when={mode() === "changes" && props.previous === null}>
                            <p class={styles.hint}>The oldest version kept: everything in it is new.</p>
                        </Show>
                        <Show when={mode() === "current"}>
                            <p class={styles.hint}>
                                Red is in the note now and not in this version; green is in this version only.
                            </p>
                        </Show>
                        <Show when={data().other && data().other?.title !== data().title}>
                            <p class={styles.hint}>
                                Title: “{data().other?.title}” → “{data().title}”
                            </p>
                        </Show>
                        <DiffView before={data().other?.body ?? ""} after={data().body} />
                    </Show>
                )}
            </Show>
        </div>
    );
}
