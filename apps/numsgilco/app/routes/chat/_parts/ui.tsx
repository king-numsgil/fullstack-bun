// Small pieces the chat's pages share: an error line, a model's label, saving a file.
import { Show } from "solid-js";
import { css } from "@/styled-system/css";
import { alert, button } from "@/styled-system/recipes";
import type { ChatModel } from "@/server/chat/types.ts";

/** What a failed call says, for the page. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong");

/** A model as pickers name it: its name, then its provider. */
export const modelLabel = (model: ChatModel): string => `${model.name} · ${model.providerName}`;

/** Saves text as a file the browser downloads. */
export function download(name: string, text: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** An error to dismiss, or nothing. */
export function ErrorLine(props: { message: string | null; onDismiss: () => void; id?: string }) {
    return (
        <Show when={props.message}>
            {(message) => {
                const a = alert({ tone: "danger" });
                return (
                    <div id={props.id} class={`${a.root} ${styles.alert}`} role="alert">
                        <span>{message()}</span>
                        <button type="button" class={button({ tone: "ghost", size: "sm" })} onClick={props.onDismiss}>
                            Dismiss
                        </button>
                    </div>
                );
            }}
        </Show>
    );
}

const styles = {
    alert: css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "3" }),
};

/**
 * Runs a call, its failure going to `setError`: for buttons whose work is a call. Never
 * rejects.
 */
export function attempt(setError: (message: string | null) => void, work: () => Promise<unknown>): Promise<void> {
    setError(null);
    return work().then(
        () => undefined,
        (error: unknown) => setError(messageOf(error)),
    );
}
