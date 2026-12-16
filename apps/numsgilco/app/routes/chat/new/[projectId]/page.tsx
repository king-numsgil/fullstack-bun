import { Title } from "@solidjs/meta";
import { createSignal, For, Loading, Show, untrack } from "solid-js";
import { noAutofill } from "@numsgil/design";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { field, tag } from "@/styled-system/recipes";
import type { ChatSetup, ProjectDetail } from "@/server/chat/actions.ts";
import { Link, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { Composer } from "../../_parts/composer.tsx";
import { ErrorLine, messageOf, modelLabel } from "../../_parts/ui.tsx";

const styles = {
    page: css({ display: "grid", gap: "4", alignContent: "end", minHeight: "[70dvh]" }),
    head: css({ display: "flex", alignItems: "end", justifyContent: "space-between", gap: "3", flexWrap: "wrap" }),
    title: css({ margin: "0" }),
    hint: css({ color: "muted", margin: "0", fontSize: "sm" }),
};

function NewChat(props: { project: ProjectDetail; setup: ChatSetup }) {
    const active = () => props.setup.models.filter((model) => model.active);
    // Read once, untracked (a pending read anywhere else throws): the picker starts there.
    const projectModel = untrack(() => props.setup.models.find((model) => model.id === props.project.modelId) ?? null);
    // The project's model when it is still active; otherwise the picker asks, at the first send.
    const [modelId, setModelId] = createSignal(projectModel?.active ? projectModel.id : "");
    const [error, setError] = createSignal<string | null>(null);
    const f = field();
    const projectId = untrack(() => props.project.id);

    async function send(content: string): Promise<boolean> {
        setError(null);
        try {
            const started = await rpc.api.chat.chats.start({ projectId, modelId: modelId(), content });
            navigate(`/chat/${started.chatId}`, { replace: true });
            return true;
        } catch (caught) {
            setError(messageOf(caught));
            return false;
        }
    }

    return (
        <section class={styles.page}>
            <Title>New chat · {props.project.name} · numsgil.co</Title>
            <div class={styles.head}>
                <h2 class={styles.title}>
                    New chat in <Link href={`/chat/projects/${projectId}`}>{props.project.name}</Link>
                </h2>
                <label class={f.root}>
                    <span class={f.label}>Model</span>
                    <select
                        {...noAutofill}
                        id="new-chat-model"
                        value={modelId()}
                        onChange={(event) => setModelId(event.currentTarget.value)}
                    >
                        <option value="" selected={modelId() === ""}>
                            Pick a model…
                        </option>
                        {/* `selected` on each: the options are rebuilt when the setup refetches. */}
                        <For each={active()}>
                            {(model) => (
                                <option value={model.id} selected={model.id === modelId()}>
                                    {modelLabel(model)}
                                </option>
                            )}
                        </For>
                    </select>
                </label>
            </div>
            <Show when={projectModel && !projectModel.active}>
                <p class={styles.hint}>
                    <span class={tag({ tone: "muted" })}>No longer active</span> The project's model,{" "}
                    {projectModel?.name}, was removed: pick another to start.
                </p>
            </Show>
            <Show when={active().length === 0}>
                <p class={styles.hint}>
                    No models yet: add one in <Link href="/chat/settings">Providers and models</Link>.
                </p>
            </Show>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />
            <Composer
                id="composer"
                replying={false}
                blocked={modelId() === "" ? "Pick a model to start" : undefined}
                onSend={send}
            />
        </section>
    );
}

/** /chat/new/:projectId: a chat that exists once its first message is sent. */
export default function NewChatPage(props: RouteProps<"/chat/new/:projectId">) {
    const project = createLiveQuery(rpc, "chat.projects.get", () => ({ id: props.params.projectId }));
    const setup = createLiveQuery(rpc, "chat.setup");
    return (
        <Loading fallback={<p>Loading…</p>}>
            <For each={[props.params.projectId]}>{() => <NewChat project={project()} setup={setup()} />}</For>
        </Loading>
    );
}
