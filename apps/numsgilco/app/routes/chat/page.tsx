import { Title } from "@solidjs/meta";
import { FolderPlus, Settings } from "@lucide/solid";
import { createSignal, For, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, panel } from "@/styled-system/recipes";
import { Link, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { ErrorLine, messageOf } from "./_parts/ui.tsx";

const styles = {
    page: css({ display: "grid", gap: "5", maxWidth: "prose" }),
    head: css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "3", flexWrap: "wrap" }),
    title: css({ margin: "0" }),
    hint: css({ color: "muted", margin: "0" }),
    list: css({ display: "grid", gap: "2", listStyle: "none", padding: "0", margin: "0" }),
    row: css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "3" }),
    form: css({ display: "flex", gap: "2", alignItems: "end" }),
    count: css({ color: "muted", fontSize: "sm" }),
};

/** /chat: the projects, a new one, and where to set up providers when there are none. */
export default function ChatHome() {
    const setup = createLiveQuery(rpc, "chat.setup");
    const sidebar = createLiveQuery(rpc, "chat.sidebar");
    const [name, setName] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    const activeModels = () => setup().models.filter((model) => model.active).length;
    const chatsIn = (projectId: string) => sidebar().chats.filter((chat) => chat.projectId === projectId).length;

    async function create(event: SubmitEvent) {
        event.preventDefault();
        if (name().trim() === "") return;
        try {
            const project = await rpc.api.chat.projects.add({ name: name().trim() });
            setName("");
            navigate(`/chat/projects/${project.id}`);
        } catch (caught) {
            setError(messageOf(caught));
        }
    }

    return (
        <section class={styles.page}>
            <Title>Chat · numsgil.co</Title>
            <div class={styles.head}>
                <h2 class={styles.title}>Chat</h2>
                <Link href="/chat/settings" class={button({ tone: "ghost", size: "sm" })}>
                    <Settings size={16} aria-hidden="true" /> Providers and models
                </Link>
            </div>
            <Show when={activeModels() === 0}>
                <div class={panel()}>
                    <p class={styles.hint}>
                        No models yet. Add a provider (Z.AI, Together AI, DigitalOcean or any OpenAI-compatible address)
                        and pick its models in <Link href="/chat/settings">Providers and models</Link>.
                    </p>
                </div>
            </Show>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />
            <form class={styles.form} onSubmit={create}>
                <label class={css({ display: "grid", gap: "1", flex: "1" })}>
                    <span class={css({ textStyle: "label", color: "muted" })}>New project</span>
                    <input
                        {...noAutofill}
                        id="chat-new-project"
                        value={name()}
                        placeholder="A character, a setting, a job…"
                        onInput={(event) => setName(event.currentTarget.value)}
                    />
                </label>
                <button type="submit" class={button({ tone: "primary" })}>
                    <FolderPlus size={16} aria-hidden="true" /> Create
                </button>
            </form>
            <Show when={sidebar().projects.length > 0} fallback={<p class={styles.hint}>No projects yet.</p>}>
                <ul id="chat-projects" class={styles.list}>
                    <For each={sidebar().projects} keyed={(project) => project.id}>
                        {(project) => (
                            <li class={`${panel({ marker: "none" })} ${styles.row}`}>
                                <Link href={`/chat/projects/${project().id}`}>{project().name}</Link>
                                <span class={styles.count}>
                                    {chatsIn(project().id)} chat{chatsIn(project().id) === 1 ? "" : "s"}
                                </span>
                                <Link href={`/chat/projects/${project().id}/new`} class={button({ size: "sm" })}>
                                    New chat
                                </Link>
                            </li>
                        )}
                    </For>
                </ul>
            </Show>
        </section>
    );
}
