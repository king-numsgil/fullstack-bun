// A chat's messages as the page shows them: yours, and replies round by round (reasoning, text,
// tool calls with their results and approval). While a reply streams its text is plain; once
// done, its last round is the server's HTML.
import { Brain, Check, ChevronLeft, ChevronRight, Copy, Pencil, RefreshCw, Wrench, X } from "@lucide/solid";
import { createSignal, For, Show, untrack } from "solid-js";
import { Lightbox, noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button, tag } from "@/styled-system/recipes";
import type { ChatModel, MessageBody, Round, ToolCallStep } from "@/server/chat/types.ts";
import { noteBlocks } from "../../spaces/[spaceId]/_parts/note-blocks.ts";
import { codeTheme } from "../../spaces/[spaceId]/_parts/code-theme.ts";
import { noteBody } from "../../spaces/[spaceId]/_parts/note-body.tsx";

const styles = {
    user: css({
        justifySelf: "end",
        maxWidth: "[min(42rem, 92%)]",
        display: "grid",
        gap: "1",
        padding: "3",
        background: "raised",
        borderWidth: "thin",
        borderStyle: "solid",
        borderColor: "line",
    }),
    reply: css({ display: "grid", gap: "2", minWidth: "0" }),
    // The notes' reading face, a step smaller (the body's size): a chat is many short blocks.
    plain: css({ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "0", textStyle: "prose", fontSize: "md" }),
    html: css({
        textStyle: "prose",
        fontSize: "md",
        overflowWrap: "anywhere",
        // Smaller than a note's headings. `[data-reply]` outranks the note body's own rules.
        "&[data-reply] h1, &[data-reply] h2": { fontSize: "xl" },
        "&[data-reply] h3": { fontSize: "lg" },
        "&[data-reply] h4, &[data-reply] h5, &[data-reply] h6": { fontSize: "md" },
    }),
    meta: css({ display: "flex", alignItems: "center", gap: "1", flexWrap: "wrap", color: "muted", fontSize: "xs" }),
    actions: css({ display: "flex", alignItems: "center", gap: "0.5", flexWrap: "wrap" }),
    count: css({ textStyle: "mono", fontSize: "xs", color: "muted" }),
    reasoning: css({
        color: "muted",
        fontSize: "sm",
        borderInlineStartWidth: "thick",
        borderInlineStartStyle: "solid",
        borderInlineStartColor: "line",
        paddingInlineStart: "3",
    }),
    summary: css({ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "1.5" }),
    call: css({
        display: "grid",
        gap: "2",
        padding: "2",
        fontSize: "sm",
        borderWidth: "thin",
        borderStyle: "dashed",
        borderColor: "line",
    }),
    callHead: css({ display: "flex", alignItems: "center", gap: "2", flexWrap: "wrap" }),
    code: css({
        textStyle: "mono",
        fontSize: "xs",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        margin: "0",
        maxHeight: "[16rem]",
        overflowY: "auto",
    }),
    renders: css({ display: "flex", gap: "2", flexWrap: "wrap" }),
    open: css({ cursor: "zoom-in" }),
    thumb: css({ display: "block", width: "[8rem]", height: "[8rem]", objectFit: "cover" }),
    error: css({ color: "danger", fontSize: "sm", margin: "0" }),
    edit: css({ display: "grid", gap: "2" }),
    editBox: css({ minHeight: "[8rem]" }),
};

/** ‹ n/m › between a message's siblings; nothing when it has none. */
export function Siblings(props: { ids: string[]; current: string; onSelect: (id: string) => void }) {
    const at = () => props.ids.indexOf(props.current);
    return (
        <Show when={props.ids.length > 1}>
            <span class={styles.actions} data-siblings>
                <button
                    type="button"
                    class={button({ tone: "ghost", size: "icon" })}
                    aria-label="Previous version"
                    disabled={at() <= 0}
                    onClick={() => props.onSelect(props.ids[at() - 1] ?? props.current)}
                >
                    <ChevronLeft size={14} aria-hidden="true" />
                </button>
                <span class={styles.count}>
                    {at() + 1}/{props.ids.length}
                </span>
                <button
                    type="button"
                    class={button({ tone: "ghost", size: "icon" })}
                    aria-label="Next version"
                    disabled={at() >= props.ids.length - 1}
                    onClick={() => props.onSelect(props.ids[at() + 1] ?? props.current)}
                >
                    <ChevronRight size={14} aria-hidden="true" />
                </button>
            </span>
        </Show>
    );
}

/** A box to change a message's text in place of it. */
function EditBox(props: { text: string; label: string; onSave: (text: string) => void; onCancel: () => void }) {
    const [text, setText] = createSignal(untrack(() => props.text));
    return (
        <div class={styles.edit}>
            <textarea
                {...noAutofill}
                class={styles.editBox}
                aria-label="Message"
                value={text()}
                onInput={(event) => setText(event.currentTarget.value)}
            />
            <div class={styles.actions}>
                <button
                    type="button"
                    class={button({ tone: "primary", size: "sm" })}
                    disabled={text().trim() === ""}
                    onClick={() => props.onSave(text())}
                >
                    {props.label}
                </button>
                <button type="button" class={button({ tone: "ghost", size: "sm" })} onClick={props.onCancel}>
                    Cancel
                </button>
            </div>
        </div>
    );
}

function CopyButton(props: { text: string }) {
    const [done, setDone] = createSignal(false);
    return (
        <button
            type="button"
            class={button({ tone: "ghost", size: "icon" })}
            aria-label="Copy"
            title="Copy"
            onClick={() =>
                void navigator.clipboard.writeText(props.text).then(() => {
                    setDone(true);
                    setTimeout(() => setDone(false), 1200);
                })
            }
        >
            <Show when={done()} fallback={<Copy size={14} aria-hidden="true" />}>
                <Check size={14} aria-hidden="true" />
            </Show>
        </button>
    );
}

/** Your message: its text, Copy, and Edit, which sends a new version beside it. */
export function UserMessage(props: {
    body: MessageBody;
    siblings: string[];
    canAct: boolean;
    onSelect: (id: string) => void;
    onResend: (text: string) => void;
}) {
    const [editing, setEditing] = createSignal(false);
    return (
        <article class={styles.user} data-message={props.body.id} data-role="user">
            <Show when={editing()} fallback={<p class={styles.plain}>{props.body.content}</p>}>
                <EditBox
                    text={props.body.content}
                    label="Send as a new version"
                    onCancel={() => setEditing(false)}
                    onSave={(text) => {
                        setEditing(false);
                        props.onResend(text);
                    }}
                />
            </Show>
            <div class={styles.actions}>
                <Siblings ids={props.siblings} current={props.body.id} onSelect={props.onSelect} />
                <CopyButton text={props.body.content} />
                <Show when={props.canAct}>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "icon" })}
                        aria-label="Edit and send again"
                        title="Edit and send again"
                        onClick={() => setEditing(true)}
                    >
                        <Pencil size={14} aria-hidden="true" />
                    </button>
                </Show>
            </div>
        </article>
    );
}

/** Reasoning: open while the model thinks, folded once it writes. */
function Reasoning(props: { text: string; thinking: boolean }) {
    return (
        <details class={styles.reasoning} open={props.thinking} data-reasoning>
            <summary class={styles.summary}>
                <Brain size={14} aria-hidden="true" /> {props.thinking ? "Thinking…" : "Thought"}
            </summary>
            <p class={styles.plain}>{props.text}</p>
        </details>
    );
}

/** A tool call: its arguments, its result (and renders), or Allow and Refuse while it waits. */
function ToolCall(props: { call: ToolCallStep; onAnswer: (allow: boolean) => void }) {
    const args = () => {
        try {
            return JSON.stringify(JSON.parse(props.call.arguments || "{}"), null, 2);
        } catch {
            return props.call.arguments;
        }
    };
    const renders = () => props.call.result?.renders ?? [];
    const [shown, setShown] = createSignal<number | null>(null);
    /** A render opens in the lightbox, among the call's others; a modified click is the browser's (a new tab). */
    function openRender(event: MouseEvent, index: number) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setShown(index);
    }
    return (
        <div class={styles.call} data-call={props.call.id} data-approval={props.call.approval}>
            <div class={styles.callHead}>
                <Wrench size={14} aria-hidden="true" />
                <strong>{props.call.name}</strong>
                <Show when={props.call.approval === "refused"}>
                    <span class={tag({ tone: "muted" })}>Refused</span>
                </Show>
                <Show when={props.call.result?.isError && props.call.approval !== "refused"}>
                    <span class={tag({ tone: "rose" })}>Failed</span>
                </Show>
                <Show when={props.call.result === null && props.call.approval !== "pending"}>
                    <span class={tag({ tone: "muted" })}>Running…</span>
                </Show>
            </div>
            <details>
                <summary class={styles.summary}>Arguments</summary>
                <pre class={styles.code}>{args()}</pre>
            </details>
            <Show when={props.call.approval === "pending"}>
                <div class={styles.actions}>
                    <button
                        type="button"
                        class={button({ tone: "primary", size: "sm" })}
                        onClick={() => props.onAnswer(true)}
                    >
                        <Check size={14} aria-hidden="true" /> Allow
                    </button>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "sm" })}
                        onClick={() => props.onAnswer(false)}
                    >
                        <X size={14} aria-hidden="true" /> Refuse
                    </button>
                </div>
            </Show>
            <Show when={props.call.result}>
                {(result) => (
                    <>
                        <Show when={result().renders.length > 0}>
                            <div class={styles.renders}>
                                <For each={result().renders} keyed={(render) => render.id}>
                                    {(render, index) => (
                                        <a
                                            href={render().url}
                                            target="_blank"
                                            rel="noopener"
                                            class={styles.open}
                                            onClick={(event) => openRender(event, index())}
                                        >
                                            <img
                                                class={styles.thumb}
                                                src={render().thumbUrl}
                                                alt={`Render ${render().id}`}
                                                loading="lazy"
                                            />
                                        </a>
                                    )}
                                </For>
                            </div>
                            <Lightbox
                                label="Render"
                                images={renders().map((render) => ({
                                    src: render.url,
                                    alt: `Render ${render.id}`,
                                    full: render.url,
                                }))}
                                index={shown()}
                                onIndex={setShown}
                            />
                        </Show>
                        <details>
                            <summary class={styles.summary}>Result</summary>
                            <pre class={styles.code}>{result().text}</pre>
                        </details>
                    </>
                )}
            </Show>
        </div>
    );
}

/** One round: reasoning, then text, then calls. The last round of a done reply is HTML. */
function RoundView(props: {
    round: Round;
    last: boolean;
    html: string;
    streaming: boolean;
    onAnswer: (callId: string, allow: boolean) => void;
}) {
    const thinking = () =>
        props.streaming && props.last && props.round.content === "" && props.round.calls.length === 0;
    return (
        <>
            <Show when={props.round.reasoning !== ""}>
                <Reasoning text={props.round.reasoning} thinking={thinking()} />
            </Show>
            <Show
                when={props.last && props.html !== ""}
                fallback={
                    <Show when={props.round.content !== ""}>
                        <p class={styles.plain}>{props.round.content}</p>
                    </Show>
                }
            >
                {/* A note's look (code and tables scroll sideways, lists, quotes), at the chat's size. */}
                <div
                    class={`${noteBody} ${styles.html} ${noteBlocks} ${codeTheme}`}
                    data-reply
                    innerHTML={props.html}
                />
            </Show>
            <For each={props.round.calls} keyed={(call) => call.id}>
                {(call) => <ToolCall call={call()} onAnswer={(allow) => props.onAnswer(call().id, allow)} />}
            </For>
        </>
    );
}

/** Finish reasons of a round that answered in full (the rest are cuts, said under the reply). */
const NORMAL_ENDS = new Set(["stop", "tool_calls"]);

/** What a cut says: Z.AI's own reasons named (its API reference), others shown as sent. */
function cutNote(reason: string): string {
    switch (reason) {
        case "length":
            return "Cut short: max tokens reached.";
        case "sensitive":
            return "Stopped by the provider's content filter.";
        case "network_error":
            return "Stopped by an error on the provider's side.";
        case "model_context_window_exceeded":
            return "Stopped: the chat no longer fits the model's context window.";
        default:
            return `Stopped by the provider (${reason}).`;
    }
}

/** A reply: its rounds, its state, and Regenerate, Edit, Copy. */
export function Reply(props: {
    body: MessageBody;
    model: ChatModel | undefined;
    siblings: string[];
    canAct: boolean;
    onSelect: (id: string) => void;
    onRegenerate: () => void;
    onEdit: (text: string) => void;
    onAnswer: (callId: string, allow: boolean) => void;
}) {
    const [editing, setEditing] = createSignal(false);
    const streaming = () => props.body.status === "streaming";
    const rounds = () =>
        props.body.steps.length > 0 ? props.body.steps : [{ reasoning: "", content: props.body.content, calls: [] }];
    /** A round the provider ended for another reason than having answered. */
    const cutReason = () =>
        rounds()
            .map((round) => round.end?.reason)
            .find((reason) => reason !== undefined && reason !== null && !NORMAL_ENDS.has(reason));
    return (
        <article
            class={styles.reply}
            data-message={props.body.id}
            data-role="assistant"
            data-status={props.body.status}
        >
            <Show
                when={editing()}
                fallback={
                    <For each={rounds()}>
                        {(round, at) => (
                            <RoundView
                                round={round}
                                last={at() === rounds().length - 1}
                                html={props.body.html}
                                streaming={streaming()}
                                onAnswer={props.onAnswer}
                            />
                        )}
                    </For>
                }
            >
                <EditBox
                    text={props.body.content}
                    label="Save"
                    onCancel={() => setEditing(false)}
                    onSave={(text) => {
                        setEditing(false);
                        props.onEdit(text);
                    }}
                />
            </Show>
            <Show when={streaming() && props.body.content === "" && rounds().every((round) => round.reasoning === "")}>
                <p class={styles.count}>Waiting for the model…</p>
            </Show>
            <Show when={props.body.status === "error"}>
                <p class={styles.error} role="alert">
                    {props.body.error ?? "The reply failed"}
                </p>
            </Show>
            <Show when={cutReason()}>
                {(reason) => (
                    <p class={styles.error} data-cut={reason()}>
                        {cutNote(reason())}
                    </p>
                )}
            </Show>
            <div class={styles.meta}>
                <Siblings ids={props.siblings} current={props.body.id} onSelect={props.onSelect} />
                <Show when={props.body.status === "stopped"}>
                    <span class={tag({ tone: "muted" })}>Stopped</span>
                </Show>
                <Show when={props.body.status === "awaiting_approval"}>
                    <span class={tag({ tone: "gold" })}>Waiting for you</span>
                </Show>
                <Show when={props.canAct}>
                    <CopyButton text={props.body.content} />
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "icon" })}
                        aria-label="Regenerate"
                        title="Regenerate"
                        onClick={props.onRegenerate}
                    >
                        <RefreshCw size={14} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "icon" })}
                        aria-label="Edit reply"
                        title="Edit reply"
                        onClick={() => setEditing(true)}
                    >
                        <Pencil size={14} aria-hidden="true" />
                    </button>
                </Show>
                <span>{props.model?.name ?? ""}</span>
                <Show when={props.body.usage}>
                    {(usage) => (
                        <span title="Tokens in, out">
                            · {usage().promptTokens.toLocaleString()} → {usage().completionTokens.toLocaleString()}
                        </span>
                    )}
                </Show>
            </div>
        </article>
    );
}
