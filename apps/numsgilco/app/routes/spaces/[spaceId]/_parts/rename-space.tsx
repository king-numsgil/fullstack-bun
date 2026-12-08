import { createSignal, Show } from "solid-js";
import { noAutofill, PencilIcon } from "@numsgil/design";
import { alert, button, dialog, field } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { rpc } from "@/app/rpc.ts";

/** The owner's pencil next to the space's name, and the dialog it opens. */
export function RenameSpace(props: { spaceId: string; name: string }) {
    const d = dialog();
    const f = field();
    const [name, setName] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    let box: HTMLDialogElement | undefined;

    async function save(event: SubmitEvent) {
        event.preventDefault();
        setError(null);
        try {
            await rpc.api.spaces.rename({ spaceId: props.spaceId, name: name() });
            box?.close();
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    return (
        <>
            <button
                id="space-rename"
                type="button"
                class={button({ tone: "ghost", size: "sm" })}
                aria-label="Rename this space"
                title="Rename"
                onClick={() => {
                    // Start from the current name, selected, ready to be typed over.
                    setName(props.name);
                    setError(null);
                    box?.showModal();
                    box?.querySelector("input")?.select();
                }}
            >
                <PencilIcon />
            </button>
            <dialog
                ref={(element) => (box = element)}
                id="space-rename-dialog"
                class={d.root}
                closedby="any"
                aria-labelledby="space-rename-title"
            >
                <form class={d.content} onSubmit={save}>
                    <h2 id="space-rename-title" class={d.title}>
                        Rename the space
                    </h2>
                    <div class={f.root}>
                        <label class={f.label} for="space-rename-input">
                            Name
                        </label>
                        <input
                            {...noAutofill}
                            id="space-rename-input"
                            required
                            value={name()}
                            onInput={(event) => setName(event.currentTarget.value)}
                        />
                    </div>
                    <Show when={error()}>
                        <p class={alert().root} role="alert">
                            {error()}
                        </p>
                    </Show>
                    <div class={d.actions}>
                        <button type="button" class={button({ tone: "ghost" })} onClick={() => box?.close()}>
                            Cancel
                        </button>
                        <button id="space-rename-save" type="submit" class={button({ tone: "primary" })}>
                            Rename
                        </button>
                    </div>
                </form>
            </dialog>
        </>
    );
}
