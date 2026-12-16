// The message box: Enter sends on a desktop (Shift+Enter for a new line), and is a new line on a
// touch screen, where the button sends; Ctrl or Cmd+Enter always sends. While a reply streams,
// the button stops it.
import { Send, Square } from "@lucide/solid";
import { createSignal, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button } from "@/styled-system/recipes";

const styles = {
    root: css({
        position: "sticky",
        bottom: "0",
        zIndex: "sticky",
        display: "flex",
        gap: "2",
        alignItems: "end",
        paddingBlock: "3",
        background: "bg",
        borderTopWidth: "thin",
        borderTopStyle: "solid",
        borderTopColor: "line",
    }),
    input: css({ flex: "1", resize: "none", maxHeight: "[40dvh]", overflowY: "auto", lineHeight: "normal" }),
};

/** A screen without a fine pointer: Enter there is a new line, the button sends. */
const touchScreen = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

export function Composer(props: {
    id: string;
    /** A reply is streaming or waiting: the button stops it, and nothing can be sent. */
    replying: boolean;
    /** Something else blocks sending (no model picked), said in the placeholder. */
    blocked?: string | undefined;
    /** Sends; resolves true when the text was taken (the box then empties). */
    onSend: (text: string) => Promise<boolean>;
    onStop?: () => void;
}) {
    const [text, setText] = createSignal("");
    const [sending, setSending] = createSignal(false);
    let box: HTMLTextAreaElement | undefined;

    const fit = () => {
        if (!box) return;
        box.style.height = "auto";
        box.style.height = `${box.scrollHeight + 2}px`;
    };

    async function send() {
        const value = text();
        if (value.trim() === "" || sending() || props.replying || props.blocked) return;
        setSending(true);
        try {
            if (await props.onSend(value)) {
                setText("");
                if (box) box.value = "";
                fit();
            }
        } finally {
            setSending(false);
        }
    }

    return (
        <form
            id={props.id}
            class={styles.root}
            onSubmit={(event) => {
                event.preventDefault();
                void send();
            }}
        >
            <textarea
                {...noAutofill}
                ref={(element) => (box = element)}
                id={`${props.id}-text`}
                class={styles.input}
                rows={2}
                value={text()}
                placeholder={props.blocked ?? "Write a message…"}
                aria-label="Message"
                onInput={(event) => {
                    setText(event.currentTarget.value);
                    fit();
                }}
                onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.isComposing) return;
                    const always = event.ctrlKey || event.metaKey;
                    if (always || (!event.shiftKey && !touchScreen())) {
                        event.preventDefault();
                        void send();
                    }
                }}
            />
            <Show
                when={props.replying}
                fallback={
                    <button
                        id={`${props.id}-send`}
                        type="submit"
                        class={button({ tone: "primary", size: "icon" })}
                        aria-label="Send"
                        title="Send"
                        disabled={text().trim() === "" || sending() || props.blocked !== undefined}
                    >
                        <Send size={18} aria-hidden="true" />
                    </button>
                }
            >
                <button
                    id={`${props.id}-stop`}
                    type="button"
                    class={button({ size: "icon" })}
                    aria-label="Stop"
                    title="Stop"
                    onClick={() => props.onStop?.()}
                >
                    <Square size={18} aria-hidden="true" />
                </button>
            </Show>
        </form>
    );
}
