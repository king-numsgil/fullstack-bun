// Creating a chat project: one dialog, rendered once by the sidebar, opened by the "+" beside
// its Projects heading. A new project opens on its settings: its prompt and tools come first.
import { createSignal, onSettled, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { alert, button } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { Modal } from "./modal.tsx";

const [open, setOpen] = createSignal(false);

/** Opens the "New project" dialog. */
export const openNewProject = () => setOpen(true);

const styles = {
    form: css({ display: "grid", gap: "4" }),
    actions: css({ display: "flex", justifyContent: "end", gap: "2" }),
};

function NewProjectForm(props: { onClose: () => void }) {
    const [name, setName] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    let input: HTMLInputElement | undefined;
    // Straight to typing: after the dialog has focused its title.
    onSettled(() => {
        requestAnimationFrame(() => input?.focus());
    });

    async function create(event: SubmitEvent) {
        event.preventDefault();
        if (name().trim() === "") return;
        setError(null);
        setBusy(true);
        try {
            const project = await rpc.api.chat.projects.add({ name: name().trim() });
            props.onClose();
            navigate(`/chat/projects/${project.id}`);
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    return (
        <form id="project-form" class={styles.form} onSubmit={create}>
            <label>
                Name
                <input
                    {...noAutofill}
                    ref={(element) => (input = element)}
                    id="project-new"
                    required
                    placeholder="A character, a setting, a job…"
                    value={name()}
                    onInput={(event) => setName(event.currentTarget.value)}
                />
            </label>
            <Show when={error()}>
                <p class={alert().root} role="alert">
                    {error()}
                </p>
            </Show>
            <div class={styles.actions}>
                <button type="button" class={button({ tone: "ghost" })} onClick={props.onClose}>
                    Cancel
                </button>
                <button id="project-create" type="submit" class={button({ tone: "primary" })} disabled={busy()}>
                    Create
                </button>
            </div>
        </form>
    );
}

/** The dialog, while open. */
export function NewProjectDialog() {
    return (
        <Show when={open()}>
            <Modal id="project-dialog" title="New project" onClose={() => setOpen(false)}>
                <NewProjectForm onClose={() => setOpen(false)} />
            </Modal>
        </Show>
    );
}
