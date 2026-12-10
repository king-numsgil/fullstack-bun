import { createSignal, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { alert, button, field } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { rpc } from "@/app/rpc.ts";
import { NoteBody } from "./note-body.tsx";

const styles = {
    // Stretched, not "start": the body is an inline-size container, which has no width of
    // its own, so sized to its content it collapses to nothing.
    section: css({ display: "grid", gap: "3" }),
    edit: css({ justifySelf: "start" }),
    form: css({ display: "grid", gap: "3", width: "full", maxWidth: "prose" }),
    source: css({ textStyle: "mono", fontSize: "md", resize: "vertical", lineHeight: "relaxed" }),
    buttons: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    hint: css({ color: "muted", margin: "0" }),
};

/**
 * What the space is for, at the top of its front page: Markdown with [[links]] and math,
 * rendered by the server. Only the owner writes it (`markdown` is null for the others), in
 * place.
 */
export function SpaceDescription(props: { spaceId: string; html: string; markdown: string | null }) {
    const f = field();
    const [editing, setEditing] = createSignal(false);
    // What was typed; until then the textarea shows the saved text (live, so a refetch
    // cannot reset what is being typed).
    const [draft, setDraft] = createSignal<string | null>(null);
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    let source: HTMLTextAreaElement | undefined;

    function open() {
        setDraft(null);
        setError(null);
        setEditing(true);
    }

    async function save(event: SubmitEvent) {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
            await rpc.api.spaces.describe({ spaceId: props.spaceId, description: source?.value ?? "" });
            setEditing(false);
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    const empty = () => props.html.trim() === "";

    return (
        <Show when={!empty() || props.markdown !== null}>
            <section id="space-description" class={styles.section} aria-label="About this space">
                <Show
                    when={editing() && props.markdown !== null}
                    fallback={
                        <>
                            <Show
                                when={!empty()}
                                fallback={
                                    <p class={styles.hint}>
                                        Say what this space is for: every member sees it here, above the notes.
                                    </p>
                                }
                            >
                                <NoteBody id="space-description-body" html={props.html} />
                            </Show>
                            <Show when={props.markdown !== null}>
                                <button
                                    id="space-describe"
                                    type="button"
                                    class={`${button({ tone: "ghost", size: "sm" })} ${styles.edit}`}
                                    onClick={open}
                                >
                                    {empty() ? "Write a description" : "Edit the description"}
                                </button>
                            </Show>
                        </>
                    }
                >
                    <form class={styles.form} onSubmit={save}>
                        <div class={f.root}>
                            <label class={f.label} for="space-description-input">
                                Description · Markdown, [[links]], $math$
                            </label>
                            <textarea
                                {...noAutofill}
                                ref={(element) => {
                                    source = element;
                                    // Once it is in the page.
                                    requestAnimationFrame(() => element.focus());
                                }}
                                id="space-description-input"
                                class={styles.source}
                                rows={8}
                                spellcheck
                                value={draft() ?? props.markdown ?? ""}
                                onInput={(event) => setDraft(event.currentTarget.value)}
                            />
                        </div>
                        <Show when={error()}>
                            <p class={alert().root} role="alert">
                                {error()}
                            </p>
                        </Show>
                        <div class={styles.buttons}>
                            <button
                                id="space-description-save"
                                type="submit"
                                class={button({ tone: "primary", size: "sm" })}
                                disabled={busy()}
                            >
                                Save
                            </button>
                            <button
                                type="button"
                                class={button({ tone: "ghost", size: "sm" })}
                                onClick={() => setEditing(false)}
                            >
                                Cancel
                            </button>
                        </div>
                    </form>
                </Show>
            </section>
        </Show>
    );
}
