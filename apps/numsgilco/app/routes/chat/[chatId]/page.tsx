import { Title } from "@solidjs/meta";
import { Download, MoreHorizontal, Pencil, SlidersHorizontal, Trash2 } from "@lucide/solid";
import { createEffect, createMemo, createSignal, For, Loading, onCleanup, Show, untrack } from "solid-js";
import { Menu, noAutofill } from "@numsgil/design";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, field, menu, tag } from "@/styled-system/recipes";
import type { ChatSetup } from "@/server/chat/actions.ts";
import { chatTag } from "@/app/chat-tags.ts";
import type { ChatDelta, ChatOutline, MessageOutline } from "@/server/chat/types.ts";
import { Link, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { Modal } from "../../_parts/modal.tsx";
import { createBodies, pathTo, siblingsOf } from "../_parts/bodies.ts";
import { Composer } from "../_parts/composer.tsx";
import { Reply, UserMessage } from "../_parts/messages.tsx";
import { inheritedFrom, ParamsEditor } from "../_parts/params-editor.tsx";
import { attempt, download, ErrorLine, modelLabel } from "../_parts/ui.tsx";

type Outline = ChatOutline & { promptNote: "used" | "missing" | null };

const styles = {
    // At least the screen's height (under the bar, inside main's padding), so the box sits at
    // the bottom of a short chat; on a long one, the head and the box stick while it scrolls.
    page: css({
        display: "flex",
        flexDirection: "column",
        gap: "4",
        maxWidth: "[52rem]",
        marginInline: "auto",
        width: "full",
        minHeight: "[calc(100dvh - var(--spacing-bar) - 2 * var(--spacing-4))]",
        md: { minHeight: "[calc(100dvh - var(--spacing-bar) - 2 * var(--spacing-6))]" },
    }),
    // Pinned under the app's bar; main's top padding is covered so text does not show above it.
    top: css({
        position: "sticky",
        top: "bar",
        zIndex: "sticky",
        display: "grid",
        gap: "1",
        marginBlockStart: "-4",
        paddingBlock: "3",
        background: "bg",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
        md: { marginBlockStart: "-6", paddingBlockStart: "6" },
    }),
    head: css({ display: "flex", alignItems: "center", gap: "2", flexWrap: "wrap" }),
    // A phone: the title has its own line, the model and the menu share the next. Wider: one row.
    title: css({
        margin: "0",
        flexBasis: "full",
        minWidth: "0",
        fontSize: "xl",
        overflowWrap: "anywhere",
        md: { flexBasis: "0", flexGrow: "1" },
    }),
    project: css({ color: "muted", fontSize: "sm" }),
    model: css({ flex: "1", minWidth: "0", fontSize: "sm", md: { flex: "initial", maxWidth: "[18rem]" } }),
    hint: css({ color: "muted", margin: "0", fontSize: "sm" }),
    messages: css({ display: "grid", gap: "5", flex: "1", alignContent: "start" }),
    row: css({ display: "flex", gap: "2", alignItems: "center", flexWrap: "wrap" }),
};

/** A pushed value that is one of the chat's deltas. */
function isDelta(value: unknown): value is ChatDelta {
    if (typeof value !== "object" || value === null) return false;
    const record = value as Record<string, unknown>;
    return (record.kind === "text" || record.kind === "calls") && typeof record.id === "string";
}

const going = (message: MessageOutline | undefined) =>
    message?.status === "streaming" || message?.status === "awaiting_approval";

function ChatView(props: { chatId: string; outline: () => Outline; setup: () => ChatSetup }) {
    const chatId = props.chatId;
    const [tick, setTick] = createSignal(0);
    const bodies = createBodies(() => setTick((n) => n + 1));
    const [error, setError] = createSignal<string | null>(null);
    const [renaming, setRenaming] = createSignal(false);
    const [tuning, setTuning] = createSignal(false);
    const [deleting, setDeleting] = createSignal(false);
    const [picking, setPicking] = createSignal<((modelId: string | null) => void) | null>(null);

    const chat = () => props.outline().chat;
    const path = createMemo(() => pathTo(props.outline().messages, chat().currentLeaf));
    const model = () => props.setup().models.find((each) => each.id === chat().modelId);
    const active = () => props.setup().models.filter((each) => each.active);
    const modelById = (id: string | null) => props.setup().models.find((each) => each.id === id);

    // What handlers need, kept in plain variables: a live query read outside tracking throws
    // while it refetches.
    let leaf: string | null = null;
    let last: MessageOutline | undefined;
    let modelActive = true;
    createEffect(
        () => ({ leaf: chat().currentLeaf, last: path().at(-1), active: model()?.active ?? false }),
        (state) => {
            leaf = state.leaf;
            last = state.last;
            modelActive = state.active;
        },
    );

    // Bodies: fetched once per version, a few at a time; a gap in the deltas fetches again.
    let disposed = false;
    let fetching = false;
    const queued = new Set<string>();
    async function fetchBodies(ids: string[]) {
        for (const id of ids) queued.add(id);
        if (fetching) return;
        fetching = true;
        try {
            while (queued.size > 0 && !disposed) {
                const batch = [...queued];
                queued.clear();
                const got = await rpc.api.chat.chats.messages({ id: chatId, ids: batch });
                if (!disposed) bodies.receive(got);
            }
        } catch {
            // The outline's next change asks again.
        } finally {
            fetching = false;
        }
    }
    createEffect(
        () => {
            tick();
            return bodies.missing(path());
        },
        (ids) => {
            if (ids.length > 0) void fetchBodies(ids);
        },
    );
    const gaps = new Set<string>();
    let gapTimer: ReturnType<typeof setTimeout> | undefined;
    const stopListening = rpc.onPush(chatTag(chatId), (data) => {
        if (!isDelta(data) || !bodies.apply(data)) return;
        gaps.add(data.id);
        gapTimer ??= setTimeout(() => {
            gapTimer = undefined;
            const ids = [...gaps];
            gaps.clear();
            void fetchBodies(ids);
        }, 500);
    });

    // Follow the end while the reader is there.
    let stick = true;
    const onScroll = () => {
        stick = innerHeight + scrollY >= document.documentElement.scrollHeight - 120;
    };
    addEventListener("scroll", onScroll, { passive: true });
    createEffect(
        () => {
            tick();
            return path().length;
        },
        () => {
            if (stick) requestAnimationFrame(() => scrollTo({ top: document.documentElement.scrollHeight }));
        },
    );
    onCleanup(() => {
        disposed = true;
        stopListening();
        clearTimeout(gapTimer);
        removeEventListener("scroll", onScroll);
    });

    /** The model to send with: none when the chat's is active, else one picked now (null: cancelled). */
    function modelForSend(): Promise<string | undefined | null> {
        if (modelActive) return Promise.resolve(undefined);
        return new Promise((resolve) => setPicking(() => resolve));
    }

    async function send(content: string): Promise<boolean> {
        const modelId = await modelForSend();
        if (modelId === null) return false;
        let ok = false;
        await attempt(setError, async () => {
            await rpc.api.chat.chats.send({ id: chatId, parentId: leaf, content, ...(modelId ? { modelId } : {}) });
            stick = true;
            ok = true;
        });
        return ok;
    }

    async function regenerate(replyId: string) {
        const modelId = await modelForSend();
        if (modelId === null) return;
        stick = true;
        await attempt(setError, () =>
            rpc.api.chat.chats.regenerate({ id: chatId, replyId, ...(modelId ? { modelId } : {}) }),
        );
    }

    async function resend(messageId: string, content: string) {
        const modelId = await modelForSend();
        if (modelId === null) return;
        stick = true;
        await attempt(setError, () =>
            rpc.api.chat.chats.resend({ id: chatId, messageId, content, ...(modelId ? { modelId } : {}) }),
        );
    }

    const select = (messageId: string) =>
        void attempt(setError, () => rpc.api.chat.chats.select({ id: chatId, messageId }));

    async function exportChat() {
        await attempt(setError, async () => {
            const file = await rpc.api.chat.chats.export({ id: chatId });
            download(file.name, file.text, "application/jsonl");
        });
    }

    const m = menu();
    return (
        <section class={styles.page}>
            <Title>{chat().title || "Chat"} · numsgil.co</Title>
            <div id="chat-top" class={styles.top}>
                <div class={styles.head}>
                    <h2 id="chat-title" class={styles.title}>
                        {chat().title || "New chat"}
                    </h2>
                    <select
                        {...noAutofill}
                        id="chat-model"
                        class={styles.model}
                        aria-label="Model"
                        value={chat().modelId}
                        onChange={(event) =>
                            void attempt(setError, () =>
                                rpc.api.chat.chats.update({ id: chatId, modelId: event.currentTarget.value }),
                            )
                        }
                    >
                        <Show when={model() && !model()?.active}>
                            <option value={chat().modelId} disabled selected>
                                {model()?.name} (no longer active)
                            </option>
                        </Show>
                        {/* `selected` on each: the options are rebuilt when the setup refetches. */}
                        <For each={active()}>
                            {(each) => (
                                <option value={each.id} selected={each.id === chat().modelId}>
                                    {modelLabel(each)}
                                </option>
                            )}
                        </For>
                    </select>
                    <Show when={model() && !model()?.active}>
                        <span
                            id="chat-model-inactive"
                            class={tag({ tone: "muted" })}
                            title="Sending asks for another model"
                        >
                            Model no longer active
                        </span>
                    </Show>
                    <Menu
                        id="chat-menu"
                        label="Chat"
                        align="end"
                        class={button({ tone: "ghost", size: "icon" })}
                        trigger={<MoreHorizontal size={18} aria-hidden="true" />}
                    >
                        <button type="button" class={m.item} onClick={() => setRenaming(true)}>
                            <Pencil size={16} aria-hidden="true" /> Rename
                        </button>
                        <button type="button" class={m.item} onClick={() => setTuning(true)}>
                            <SlidersHorizontal size={16} aria-hidden="true" /> Parameters
                        </button>
                        <button id="chat-export" type="button" class={m.item} onClick={() => void exportChat()}>
                            <Download size={16} aria-hidden="true" /> Export (JSONL)
                        </button>
                        <hr class={m.separator} />
                        <button id="chat-delete" type="button" class={m.item} onClick={() => setDeleting(true)}>
                            <Trash2 size={16} aria-hidden="true" /> Delete
                        </button>
                    </Menu>
                </div>
                <Link href={`/chat/projects/${chat().projectId}`} class={styles.project}>
                    Project settings
                </Link>
                <Show when={props.outline().promptNote === "missing"}>
                    <p class={styles.hint}>The project's note can't be read: its text is used as the prompt.</p>
                </Show>
            </div>
            <ErrorLine id="chat-error" message={error()} onDismiss={() => setError(null)} />

            <div id="messages" class={styles.messages}>
                <For each={path()} keyed={(message) => message.id}>
                    {(message) => {
                        const body = () => {
                            tick();
                            return bodies.get(message().id);
                        };
                        const siblings = () => siblingsOf(props.outline().messages, message()).map((each) => each.id);
                        const settled = () => !going(path().at(-1));
                        return (
                            <Show when={body()}>
                                {(shown) => (
                                    <Show
                                        when={shown().role === "assistant"}
                                        fallback={
                                            <UserMessage
                                                body={shown()}
                                                siblings={siblings()}
                                                canAct={settled()}
                                                onSelect={select}
                                                onResend={(text) => void resend(shown().id, text)}
                                            />
                                        }
                                    >
                                        <Reply
                                            body={shown()}
                                            model={modelById(shown().modelId)}
                                            siblings={siblings()}
                                            canAct={settled()}
                                            onSelect={select}
                                            onRegenerate={() => void regenerate(shown().id)}
                                            onEdit={(text) =>
                                                void attempt(setError, () =>
                                                    rpc.api.chat.chats.edit({
                                                        id: chatId,
                                                        messageId: shown().id,
                                                        content: text,
                                                    }),
                                                )
                                            }
                                            onAnswer={(callId, allow) =>
                                                void attempt(setError, () =>
                                                    rpc.api.chat.chats.answer({
                                                        id: chatId,
                                                        replyId: shown().id,
                                                        callId,
                                                        allow,
                                                    }),
                                                )
                                            }
                                        />
                                    </Show>
                                )}
                            </Show>
                        );
                    }}
                </For>
            </div>

            <Composer
                id="composer"
                replying={going(path().at(-1))}
                onSend={send}
                onStop={() => {
                    const replyId = last?.id;
                    if (replyId) void attempt(setError, () => rpc.api.chat.chats.stop({ id: chatId, replyId }));
                }}
            />

            <Show when={picking()}>
                {(resolve) => (
                    <Modal
                        id="pick-model"
                        title="Pick a model to go on"
                        onClose={() => {
                            resolve()(null);
                            setPicking(null);
                        }}
                    >
                        <p class={styles.hint}>
                            {model()?.name ?? "This chat's model"} is no longer active. The chat moves to the model you
                            pick.
                        </p>
                        <For
                            each={active()}
                            fallback={<p class={styles.hint}>No active models: add one in settings.</p>}
                        >
                            {(each) => (
                                <button
                                    type="button"
                                    class={button()}
                                    data-model={each.id}
                                    onClick={() => {
                                        resolve()(each.id);
                                        setPicking(null);
                                    }}
                                >
                                    {modelLabel(each)}
                                </button>
                            )}
                        </For>
                    </Modal>
                )}
            </Show>

            <Show when={renaming()}>
                <RenameDialog
                    title={chat().title}
                    onClose={() => setRenaming(false)}
                    onSave={(title) =>
                        attempt(setError, async () => {
                            await rpc.api.chat.chats.update({ id: chatId, title });
                            setRenaming(false);
                        })
                    }
                />
            </Show>

            <Show when={tuning()}>
                <Modal id="chat-params" title="This chat's parameters" onClose={() => setTuning(false)}>
                    <ChatParams chatId={chatId} outline={props.outline} setup={props.setup} />
                </Modal>
            </Show>

            <Show when={deleting()}>
                <Modal id="chat-delete-dialog" title="Delete this chat?" onClose={() => setDeleting(false)}>
                    <p class={styles.hint}>Every message and every branch goes, for good.</p>
                    <div class={styles.row}>
                        <button
                            id="chat-delete-confirm"
                            type="button"
                            class={button({ tone: "danger" })}
                            onClick={() => {
                                const projectId = chat().projectId;
                                void attempt(setError, async () => {
                                    await rpc.api.chat.chats.remove({ id: chatId });
                                    navigate(`/chat/projects/${projectId}`, { replace: true });
                                });
                            }}
                        >
                            Delete
                        </button>
                        <button type="button" class={button({ tone: "ghost" })} onClick={() => setDeleting(false)}>
                            Cancel
                        </button>
                    </div>
                </Modal>
            </Show>
        </section>
    );
}

function RenameDialog(props: { title: string; onClose: () => void; onSave: (title: string) => Promise<void> }) {
    const [title, setTitle] = createSignal(untrack(() => props.title));
    const f = field();
    return (
        <Modal id="chat-rename" title="Rename" onClose={props.onClose}>
            <form
                class={css({ display: "grid", gap: "3" })}
                onSubmit={(event) => {
                    event.preventDefault();
                    if (title().trim()) void props.onSave(title().trim());
                }}
            >
                <label class={f.root}>
                    <span class={f.label}>Title (no longer generated once set)</span>
                    <input
                        {...noAutofill}
                        id="chat-rename-input"
                        value={title()}
                        onInput={(event) => setTitle(event.currentTarget.value)}
                    />
                </label>
                <button type="submit" class={button({ tone: "primary" })}>
                    Save
                </button>
            </form>
        </Modal>
    );
}

/** The chat's own parameters, over its project's and its model's. */
function ChatParams(props: { chatId: string; outline: () => Outline; setup: () => ChatSetup }) {
    const project = createLiveQuery(rpc, "chat.projects.get", () => ({ id: props.outline().chat.projectId }));
    const model = () => props.setup().models.find((each) => each.id === props.outline().chat.modelId);
    return (
        <Loading fallback={<p>Loading…</p>}>
            <For each={[props.chatId]}>
                {() => (
                    <ParamsEditor
                        id="chat-params-form"
                        value={props.outline().chat.params}
                        inherited={inheritedFrom([
                            { name: "model", params: model()?.params ?? {} },
                            { name: "project", params: project().params },
                        ])}
                        onSave={(params) => rpc.api.chat.chats.update({ id: props.chatId, params })}
                    />
                )}
            </For>
        </Loading>
    );
}

/** /chat/:chatId: a chat, its branch shown, and the box to go on. */
export default function ChatPage(props: RouteProps<"/chat/:chatId">) {
    // Out here, with the <Loading> inside: the view seeds plain state from them.
    const outline = createLiveQuery(rpc, "chat.chats.outline", () => ({ id: props.params.chatId }));
    const setup = createLiveQuery(rpc, "chat.setup");
    return (
        <Loading fallback={<p>Loading…</p>}>
            {/* A new view for each chat: its bodies and deltas are that chat's. */}
            <For each={[props.params.chatId]}>
                {(chatId) => <ChatView chatId={chatId} outline={outline} setup={setup} />}
            </For>
        </Loading>
    );
}
