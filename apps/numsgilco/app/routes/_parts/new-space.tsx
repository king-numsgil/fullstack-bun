// Creating a space: one dialog, rendered once by the layout, opened from the home page's
// button and the scope menu's "+".
import { createSignal, onSettled, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { alert, button } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { Modal } from "./modal.tsx";

const [open, setOpen] = createSignal(false);

/** Opens the "Create a space" dialog. */
export const openNewSpace = () => setOpen(true);

const styles = {
    form: css({ display: "grid", gap: "4" }),
    actions: css({ display: "flex", justifyContent: "end", gap: "2" }),
};

function NewSpaceForm(props: { onClose: () => void }) {
    const [name, setName] = createSignal("");
    const [starter, setStarter] = createSignal(true);
    const [error, setError] = createSignal<string | null>(null);
    const [busy, setBusy] = createSignal(false);
    let input: HTMLInputElement | undefined;
    // Straight to typing: after the dialog has focused its title.
    onSettled(() => {
        requestAnimationFrame(() => input?.focus());
    });

    async function create(event: SubmitEvent) {
        event.preventDefault();
        setError(null);
        setBusy(true);
        try {
            const space = await rpc.api.spaces.create({ name: name(), starter: starter() });
            props.onClose();
            navigate(`/spaces/${space.id}`);
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    return (
        <form id="space-form" class={styles.form} onSubmit={create}>
            <label>
                Name
                <input
                    {...noAutofill}
                    ref={(element) => (input = element)}
                    id="space-new"
                    required
                    placeholder="A world, a design document…"
                    value={name()}
                    onInput={(event) => setName(event.currentTarget.value)}
                />
            </label>
            <label>
                <input
                    id="space-starter"
                    type="checkbox"
                    checked={starter()}
                    onChange={(event) => setStarter(event.currentTarget.checked)}
                />{" "}
                Start with the guide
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
                <button id="space-create" type="submit" class={button({ tone: "primary" })} disabled={busy()}>
                    Create
                </button>
            </div>
        </form>
    );
}

/** The dialog, while open. */
export function NewSpaceDialog() {
    return (
        <Show when={open()}>
            <Modal id="space-dialog" title="Create a space" onClose={() => setOpen(false)}>
                <NewSpaceForm onClose={() => setOpen(false)} />
            </Modal>
        </Show>
    );
}
