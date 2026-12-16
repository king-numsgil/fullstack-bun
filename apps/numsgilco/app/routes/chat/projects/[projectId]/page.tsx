import { Title } from "@solidjs/meta";
import { ArrowLeft, Link2, MessageSquarePlus, Unlink } from "@lucide/solid";
import { createSignal, For, Loading, Show, untrack } from "solid-js";
import { noAutofill } from "@numsgil/design";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, field, panel, tag } from "@/styled-system/recipes";
import type { ChatSetup, ProjectDetail } from "@/server/chat/actions.ts";
import type { ToolSetting } from "@/server/chat/types.ts";
import { Link, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { Modal } from "../../../_parts/modal.tsx";
import { inheritedFrom, ParamsEditor } from "../../_parts/params-editor.tsx";
import { attempt, ErrorLine, messageOf, modelLabel } from "../../_parts/ui.tsx";

const styles = {
    page: css({ display: "grid", gap: "6", maxWidth: "[56rem]" }),
    back: css({ display: "inline-flex", alignItems: "center", gap: "1", color: "muted", fontSize: "sm" }),
    head: css({ display: "flex", alignItems: "end", justifyContent: "space-between", gap: "3", flexWrap: "wrap" }),
    section: css({ display: "grid", gap: "3" }),
    heading: css({ textStyle: "heading", margin: "0" }),
    hint: css({ color: "muted", margin: "0", fontSize: "sm" }),
    row: css({ display: "flex", alignItems: "center", gap: "2", flexWrap: "wrap" }),
    grow: css({ flex: "1", minWidth: "0" }),
    prompt: css({ minHeight: "[14rem]", fontFamily: "mono", fontSize: "sm" }),
    results: css({ display: "grid", gap: "1", listStyle: "none", padding: "0", margin: "0" }),
    tools: css({ display: "grid", gap: "2", listStyle: "none", padding: "0", margin: "0" }),
    tool: css({
        display: "grid",
        gap: "1",
        gridTemplateColumns: "[minmax(0, 1fr) auto]",
        alignItems: "start",
        paddingBlock: "2",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    toolName: css({ textStyle: "mono", fontSize: "sm", fontWeight: "bold" }),
    toolHint: css({ color: "muted", fontSize: "xs", gridColumn: "[1]" }),
};

/** The project's note, when it is linked and can be read. */
const linkedNote = (project: ProjectDetail) =>
    project.note !== null && project.note !== "missing" ? project.note : undefined;

/** The prompt: the project's text, or a note that replaces it while it can be read. */
function PromptSection(props: { project: ProjectDetail }) {
    const [text, setText] = createSignal(untrack(() => props.project.systemPrompt));
    const [saved, setSaved] = createSignal(true);
    const [search, setSearch] = createSignal("");
    const [found, setFound] = createSignal<{ id: string; title: string; spaceName: string }[]>([]);
    const [error, setError] = createSignal<string | null>(null);
    const f = field();
    let asked = 0;
    async function find(value: string) {
        setSearch(value);
        const call = ++asked;
        if (value.trim().length < 2) {
            setFound([]);
            return;
        }
        try {
            const results = await rpc.api.search({ text: value.trim() });
            if (call === asked) setFound(results.notes);
        } catch (caught) {
            setError(messageOf(caught));
        }
    }
    const link = (noteId: string | null) =>
        void attempt(setError, async () => {
            await rpc.api.chat.projects.update({ id: props.project.id, noteId });
            setSearch("");
            setFound([]);
        });
    return (
        <section class={styles.section} aria-labelledby="prompt-heading">
            <h3 id="prompt-heading" class={styles.heading}>
                System prompt
            </h3>
            <div class={`${panel()} ${styles.section}`}>
                <Show
                    when={props.project.note}
                    fallback={
                        <label class={f.root}>
                            <span class={f.label}>Or a note: it replaces the text while you can read it</span>
                            <input
                                {...noAutofill}
                                id="project-note-search"
                                value={search()}
                                placeholder="Find a note by title…"
                                onInput={(event) => void find(event.currentTarget.value)}
                            />
                        </label>
                    }
                >
                    {
                        <div class={styles.row}>
                            <Link2 size={16} aria-hidden="true" />
                            <Show
                                when={linkedNote(props.project)}
                                fallback={
                                    <span class={styles.grow}>
                                        The linked note can't be read (deleted, or no longer shared with you): the text
                                        below is used.
                                    </span>
                                }
                            >
                                {(linked) => (
                                    <span id="project-note" class={styles.grow}>
                                        The prompt is{" "}
                                        <Link href={`/spaces/${linked().spaceId}/notes/${linked().id}`}>
                                            {linked().title}
                                        </Link>{" "}
                                        <span class={styles.hint}>
                                            ({linked().spaceName}), rendered as its readers see it.
                                        </span>
                                    </span>
                                )}
                            </Show>
                            <button
                                type="button"
                                class={button({ tone: "ghost", size: "sm" })}
                                onClick={() => link(null)}
                            >
                                <Unlink size={14} aria-hidden="true" /> Unlink
                            </button>
                        </div>
                    }
                </Show>
                <Show when={found().length > 0}>
                    <ul class={styles.results}>
                        <For each={found()} keyed={(note) => note.id}>
                            {(note) => (
                                <li>
                                    <button
                                        type="button"
                                        class={button({ tone: "ghost", size: "sm" })}
                                        onClick={() => link(note().id)}
                                    >
                                        {note().title} <span class={styles.hint}>{note().spaceName}</span>
                                    </button>
                                </li>
                            )}
                        </For>
                    </ul>
                </Show>
                <label class={f.root}>
                    <span class={f.label}>Text</span>
                    <textarea
                        {...noAutofill}
                        id="project-prompt"
                        class={styles.prompt}
                        value={text()}
                        onInput={(event) => {
                            setText(event.currentTarget.value);
                            setSaved(false);
                        }}
                    />
                </label>
                <div class={styles.row}>
                    <button
                        id="project-prompt-save"
                        type="button"
                        class={button({ tone: "primary", size: "sm" })}
                        disabled={saved()}
                        onClick={() =>
                            void attempt(setError, async () => {
                                await rpc.api.chat.projects.update({ id: props.project.id, systemPrompt: text() });
                                setSaved(true);
                            })
                        }
                    >
                        {saved() ? "Saved" : "Save prompt"}
                    </button>
                </div>
                <ErrorLine message={error()} onDismiss={() => setError(null)} />
            </div>
        </section>
    );
}

/** Each tool off, on, or asking first; only for models that call tools. */
function ToolsSection(props: { project: ProjectDetail; setup: ChatSetup }) {
    const [error, setError] = createSignal<string | null>(null);
    const set = (name: string, setting: ToolSetting | "off") => {
        const tools: Record<string, ToolSetting> = { ...props.project.tools };
        if (setting === "off") delete tools[name];
        else tools[name] = setting;
        void attempt(setError, () => rpc.api.chat.projects.update({ id: props.project.id, tools }));
    };
    return (
        <section class={styles.section} aria-labelledby="tools-heading">
            <h3 id="tools-heading" class={styles.heading}>
                Tools
            </h3>
            <p class={styles.hint}>
                The app's own tools (your notes and image generation), called as you. Only models marked "Calls tools"
                get them. "Ask first" pauses the reply until you allow the call.
            </p>
            <ul id="project-tools" class={`${panel()} ${styles.tools}`}>
                <For each={props.setup.tools} keyed={(tool) => tool.name}>
                    {(tool) => (
                        <li class={styles.tool} data-tool={tool().name}>
                            <span class={styles.toolName}>
                                {tool().name}{" "}
                                <Show when={!tool().readOnly}>
                                    <span class={tag({ tone: "gold" })}>Changes things</span>
                                </Show>
                            </span>
                            <select
                                {...noAutofill}
                                aria-label={`${tool().name}: off, on or ask first`}
                                value={props.project.tools[tool().name] ?? "off"}
                                onChange={(event) => set(tool().name, event.currentTarget.value as ToolSetting | "off")}
                            >
                                <option value="off">Off</option>
                                <option value="on">On</option>
                                <option value="ask">Ask first</option>
                            </select>
                            <span class={styles.toolHint}>{tool().description.split(". ")[0]}.</span>
                        </li>
                    )}
                </For>
            </ul>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />
        </section>
    );
}

/** Deletes the project and its chats, after saying how many go. */
function DeleteProject(props: { project: ProjectDetail }) {
    const [count, setCount] = createSignal<number | null>(null);
    const [error, setError] = createSignal<string | null>(null);
    return (
        <section class={styles.section}>
            <div class={styles.row}>
                <button
                    id="project-delete"
                    type="button"
                    class={button({ tone: "danger", size: "sm" })}
                    onClick={() =>
                        void attempt(setError, async () =>
                            setCount((await rpc.api.chat.projects.deletion({ id: props.project.id })).chats),
                        )
                    }
                >
                    Delete project
                </button>
            </div>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />
            <Show when={count() !== null}>
                <Modal
                    id="project-delete-dialog"
                    title={`Delete ${props.project.name}?`}
                    onClose={() => setCount(null)}
                >
                    <p class={styles.hint}>
                        {count() === 0
                            ? "It has no chats."
                            : `${count()} chat${count() === 1 ? "" : "s"} go${count() === 1 ? "es" : ""} with it, for good.`}{" "}
                        A note used as its prompt stays.
                    </p>
                    <div class={styles.row}>
                        <button
                            id="project-delete-confirm"
                            type="button"
                            class={button({ tone: "danger" })}
                            onClick={() =>
                                void attempt(setError, async () => {
                                    await rpc.api.chat.projects.remove({ id: props.project.id });
                                    navigate("/chat", { replace: true });
                                })
                            }
                        >
                            Delete
                        </button>
                        <button type="button" class={button({ tone: "ghost" })} onClick={() => setCount(null)}>
                            Cancel
                        </button>
                    </div>
                </Modal>
            </Show>
        </section>
    );
}

function ProjectSettings(props: { project: ProjectDetail; setup: ChatSetup }) {
    const [name, setName] = createSignal(untrack(() => props.project.name));
    const [error, setError] = createSignal<string | null>(null);
    const f = field();
    const model = () => props.setup.models.find((each) => each.id === props.project.modelId) ?? null;
    return (
        <section class={styles.page}>
            <Link href="/chat" class={styles.back}>
                <ArrowLeft size={14} aria-hidden="true" /> Chat
            </Link>
            <div class={styles.head}>
                <label class={`${f.root} ${styles.grow}`}>
                    <span class={f.label}>Project</span>
                    <input
                        {...noAutofill}
                        id="project-name"
                        value={name()}
                        onInput={(event) => setName(event.currentTarget.value)}
                        onChange={() =>
                            name().trim() &&
                            void attempt(setError, () =>
                                rpc.api.chat.projects.update({ id: props.project.id, name: name().trim() }),
                            )
                        }
                    />
                </label>
                <Link href={`/chat/new/${props.project.id}`} class={button({ tone: "primary" })}>
                    <MessageSquarePlus size={16} aria-hidden="true" /> New chat
                </Link>
            </div>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />

            <PromptSection project={props.project} />

            <section class={styles.section} aria-labelledby="model-heading">
                <h3 id="model-heading" class={styles.heading}>
                    Model and parameters
                </h3>
                <div class={`${panel()} ${styles.section}`}>
                    <label class={f.root}>
                        <span class={f.label}>New chats start with</span>
                        <select
                            {...noAutofill}
                            id="project-model"
                            value={props.project.modelId ?? ""}
                            onChange={(event) =>
                                void attempt(setError, () =>
                                    rpc.api.chat.projects.update({
                                        id: props.project.id,
                                        modelId: event.currentTarget.value || null,
                                    }),
                                )
                            }
                        >
                            {/* `selected` on each: the options are rebuilt when the setup refetches. */}
                            <option value="" selected={props.project.modelId === null}>
                                Pick at each new chat
                            </option>
                            <For
                                each={props.setup.models.filter(
                                    (each) => each.active || each.id === props.project.modelId,
                                )}
                            >
                                {(each) => (
                                    <option value={each.id} selected={each.id === props.project.modelId}>
                                        {modelLabel(each)}
                                        {each.active ? "" : " (no longer active)"}
                                    </option>
                                )}
                            </For>
                        </select>
                    </label>
                    <ParamsEditor
                        id="project-params"
                        value={props.project.params}
                        inherited={inheritedFrom(model() ? [{ name: "model", params: model()?.params ?? {} }] : [])}
                        onSave={(params) => rpc.api.chat.projects.update({ id: props.project.id, params })}
                    />
                </div>
            </section>

            <ToolsSection project={props.project} setup={props.setup} />
            <DeleteProject project={props.project} />
        </section>
    );
}

/** /chat/projects/:projectId: a project's prompt, model, parameters and tools. */
export default function ProjectPage(props: RouteProps<"/chat/projects/:projectId">) {
    const project = createLiveQuery(rpc, "chat.projects.get", () => ({ id: props.params.projectId }));
    const setup = createLiveQuery(rpc, "chat.setup");
    // The queries out here, a <Loading> around the forms: they seed their fields from the
    // project, and a query made inside the boundary that waits for it rebuilds them forever.
    return (
        <Loading fallback={<p>Loading…</p>}>
            <Title>{project().name} · Chat · numsgil.co</Title>
            {/* A new form for each project: its fields start from that project. */}
            <For each={[props.params.projectId]}>{() => <ProjectSettings project={project()} setup={setup()} />}</For>
        </Loading>
    );
}
