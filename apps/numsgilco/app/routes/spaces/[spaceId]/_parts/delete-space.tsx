import { createSignal, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { alert, button, dialog, field } from "@/styled-system/recipes";
import { RpcError, type RpcErrorPayload } from "@numsgil/framework/errors";
import type { SpaceDeletion } from "@/server/spaces.ts";
import { messageFor } from "@/app/errors.ts";
import { navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    zone: css({
        display: "grid",
        gap: "2",
        justifyItems: "start",
        paddingBlockStart: "6",
        borderBlockStartWidth: "thin",
        borderBlockStartStyle: "solid",
        borderBlockStartColor: "line",
        "& h3": { margin: "0", color: "danger" },
        "& p": { margin: "0", color: "muted", fontSize: "sm" },
    }),
    losses: css({ margin: "0", paddingInlineStart: "5", display: "grid", gap: "1" }),
    name: css({ fontWeight: "bold", overflowWrap: "anywhere" }),
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * DELETE /delete-space/<id> (server.ts): never a procedure, so no MCP client can call it.
 * Fails with an RpcError, like a procedure, so `messageFor` explains it.
 */
async function deleteSpace(spaceId: string, name: string): Promise<void> {
    const response = await fetch(`/delete-space/${spaceId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
    });
    if (response.ok) return;
    const body = (await response.json().catch(() => null)) as { error: RpcErrorPayload } | null;
    throw body?.error
        ? RpcError.fromPayload(body.error)
        : new RpcError("INTERNAL", `Deleting failed (${response.status})`);
}

/**
 * The owner's way to delete the space, at the bottom of its front page: a button, then a
 * dialog that says what goes (counted) and asks for the space's name before it will act.
 */
export function DeleteSpace(props: { spaceId: string; name: string }) {
    const d = dialog();
    const f = field();
    const [name, setName] = createSignal("");
    const [typed, setTyped] = createSignal("");
    const [losses, setLosses] = createSignal<SpaceDeletion | null>(null);
    const [busy, setBusy] = createSignal(false);
    const [error, setError] = createSignal<string | null>(null);
    let box: HTMLDialogElement | undefined;
    let input: HTMLInputElement | undefined;

    async function open() {
        // The name as it is now: the dialog asks for exactly this.
        setName(props.name);
        setTyped("");
        setError(null);
        setLosses(null);
        box?.showModal();
        input?.focus();
        try {
            setLosses(await rpc.api.spaces.deletion({ spaceId: props.spaceId }));
        } catch (failure) {
            setError(messageFor(failure));
        }
    }

    async function confirm(event: SubmitEvent) {
        event.preventDefault();
        if (typed() !== name() || busy()) return;
        setBusy(true);
        setError(null);
        try {
            await deleteSpace(props.spaceId, typed());
            box?.close();
            navigate("/", { replace: true });
        } catch (failure) {
            setError(messageFor(failure));
        } finally {
            setBusy(false);
        }
    }

    return (
        <section id="space-danger" class={styles.zone}>
            <h3>Delete this space</h3>
            <p>Deletes every note in it, their history and its trash, for good. Nothing can bring it back.</p>
            <button id="space-delete" type="button" class={button({ tone: "danger", size: "sm" })} onClick={open}>
                Delete this space…
            </button>
            <dialog
                ref={(element) => (box = element)}
                id="space-delete-dialog"
                class={d.root}
                closedby="any"
                aria-labelledby="space-delete-title"
            >
                <form class={d.content} onSubmit={confirm}>
                    <h2 id="space-delete-title" class={d.title}>
                        Delete <span class={styles.name}>{name()}</span> forever?
                    </h2>
                    <div id="space-delete-warning" class={alert({ tone: "danger" }).root} role="alert">
                        <p class={alert({ tone: "danger" }).title}>This cannot be undone.</p>
                        <p>Everything in this space is deleted now, for everyone. Nothing goes to the trash:</p>
                        <Show when={losses()} fallback={<p>Counting what it holds…</p>}>
                            {(what) => (
                                <ul id="space-delete-losses" class={styles.losses}>
                                    <li>{count(what().notes, "note", "notes")}</li>
                                    <li>
                                        {count(what().versions, "saved version", "saved versions")}: all their history
                                    </li>
                                    <li>{count(what().trashed, "note", "notes")} in its trash</li>
                                    <li>
                                        {count(what().files, "uploaded file", "uploaded files")}, removed from storage
                                    </li>
                                    <Show when={what().members > 0}>
                                        <li>{count(what().members, "other member loses", "other members lose")} it</li>
                                    </Show>
                                </ul>
                            )}
                        </Show>
                    </div>
                    <div class={f.root}>
                        <label class={f.label} for="space-delete-name">
                            To confirm, type the space's name: <span class={styles.name}>{name()}</span>
                        </label>
                        <input
                            ref={(element) => (input = element)}
                            {...noAutofill}
                            id="space-delete-name"
                            spellcheck={false}
                            value={typed()}
                            onInput={(event) => setTyped(event.currentTarget.value)}
                        />
                    </div>
                    <Show when={error()}>
                        <p class={alert().root} role="alert">
                            {error()}
                        </p>
                    </Show>
                    <div class={d.actions}>
                        <button type="button" class={button({ tone: "ghost" })} onClick={() => box?.close()}>
                            Keep it
                        </button>
                        <button
                            id="space-delete-confirm"
                            type="submit"
                            class={button({ tone: "danger" })}
                            disabled={typed() !== name() || busy()}
                        >
                            {busy() ? "Deleting…" : "Delete this space forever"}
                        </button>
                    </div>
                </form>
            </dialog>
        </section>
    );
}
