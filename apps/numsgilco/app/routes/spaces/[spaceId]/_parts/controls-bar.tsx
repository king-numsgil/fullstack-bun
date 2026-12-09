import { createEffect, createSignal, For, Show } from "solid-js";
import { css } from "@/styled-system/css";
import { alert, button } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { rpc } from "@/app/rpc.ts";
import { clearOverrides, currentOverrides, overridesOf } from "./overrides.ts";
import { railStyles } from "./rail-styles.ts";

const styles = {
    changes: css({ flex: "1", minWidth: "0", display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2" }),
    lead: css({ textStyle: "label", color: "muted" }),
    change: css({ textStyle: "mono", fontSize: "sm" }),
    hint: css({ color: "muted", fontSize: "sm" }),
};

/**
 * Sticky over a note whose controls were moved: what changed, Reset, and for editors Save,
 * which writes those properties to this note only (`notes.setProperties`), against the version
 * the page shows. The values are forgotten once the page shows the saved version.
 */
export function ControlsBar(props: { noteId: string; version: number; canEdit: boolean }) {
    const changes = () => [...overridesOf(props.noteId)];
    const [saving, setSaving] = createSignal(false);
    const [error, setError] = createSignal<string | null>(null);
    // The version a save made: once the page shows it, the saved values are what it says.
    const [saved, setSaved] = createSignal<number | null>(null);

    createEffect(
        () => ({ version: props.version, saved: saved(), noteId: props.noteId }),
        ({ version, saved: made, noteId }) => {
            if (made !== null && version >= made) {
                setSaved(null);
                clearOverrides(noteId);
            }
        },
    );

    async function save(noteId: string, baseVersion: number) {
        setSaving(true);
        setError(null);
        try {
            const properties = [...currentOverrides(noteId)].map(([key, value]) => ({ key, value }));
            const result = await rpc.api.notes.setProperties({ noteId, baseVersion, properties });
            setSaved(result.version);
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setSaving(false);
        }
    }

    return (
        <Show when={changes().length > 0}>
            <div id="controls-bar" class={railStyles.editorBar} role="region" aria-label="Values not saved">
                <p class={styles.changes}>
                    <span class={styles.lead}>Not saved</span>
                    <For each={changes()}>
                        {([key, value]) => (
                            <span class={styles.change}>
                                {key} {value}
                            </span>
                        )}
                    </For>
                </p>
                <Show when={!props.canEdit}>
                    <span class={styles.hint}>Only the note's editors can save values.</span>
                </Show>
                <button
                    id="controls-reset"
                    type="button"
                    class={button({ tone: "ghost", size: "sm" })}
                    data-note={props.noteId}
                    onClick={(event) => clearOverrides(event.currentTarget.dataset.note ?? "")}
                >
                    Reset
                </button>
                <Show when={props.canEdit}>
                    <button
                        id="controls-save"
                        type="button"
                        class={button({ size: "sm" })}
                        disabled={saving()}
                        // From the button: a live query read in a handler throws while it refetches.
                        data-note={props.noteId}
                        data-version={props.version}
                        onClick={(event) =>
                            void save(
                                event.currentTarget.dataset.note ?? "",
                                Number(event.currentTarget.dataset.version),
                            )
                        }
                    >
                        {saving() ? "Saving…" : "Save"}
                    </button>
                </Show>
                <Show when={error()}>
                    <p class={alert().root} role="alert">
                        {error()}
                    </p>
                </Show>
            </div>
        </Show>
    );
}
