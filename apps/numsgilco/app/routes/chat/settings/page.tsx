import { Title } from "@solidjs/meta";
import { ArrowLeft, KeyRound, Plus, Trash2 } from "@lucide/solid";
import { createSignal, For, Loading, Show, untrack } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, field, panel, tag } from "@/styled-system/recipes";
import type { ChatSetup } from "@/server/chat/actions.ts";
import type { PresetId } from "@/server/chat/provider.ts";
import type { ChatModel, ChatProvider } from "@/server/chat/types.ts";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { Modal } from "../../_parts/modal.tsx";
import { ParamsEditor } from "../_parts/params-editor.tsx";
import { attempt, ErrorLine, messageOf, modelLabel } from "../_parts/ui.tsx";

const styles = {
    page: css({ display: "grid", gap: "6", maxWidth: "[56rem]" }),
    back: css({ display: "inline-flex", alignItems: "center", gap: "1", color: "muted", fontSize: "sm" }),
    title: css({ margin: "0" }),
    section: css({ display: "grid", gap: "3" }),
    heading: css({ textStyle: "heading", margin: "0" }),
    hint: css({ color: "muted", margin: "0", fontSize: "sm" }),
    list: css({ display: "grid", gap: "2", listStyle: "none", padding: "0", margin: "0" }),
    row: css({ display: "flex", alignItems: "center", gap: "3", flexWrap: "wrap" }),
    grow: css({ flex: "1", minWidth: "0" }),
    muted: css({ color: "muted", fontSize: "sm", overflowWrap: "anywhere" }),
    form: css({ display: "grid", gap: "3" }),
    inline: css({ display: "flex", gap: "2", alignItems: "end", flexWrap: "wrap" }),
    checks: css({ display: "flex", gap: "4", flexWrap: "wrap" }),
    check: css({ display: "inline-flex", gap: "2", alignItems: "center", fontSize: "sm" }),
    details: css({ display: "grid", gap: "3" }),
    summary: css({ cursor: "pointer", display: "flex", alignItems: "center", gap: "2", flexWrap: "wrap" }),
};

/** A provider: its address and key's end, a new key, removal. */
function ProviderRow(props: { provider: ChatProvider }) {
    const [key, setKey] = createSignal("");
    const [replacing, setReplacing] = createSignal(false);
    const [removing, setRemoving] = createSignal(false);
    const [error, setError] = createSignal<string | null>(null);
    const f = field();
    return (
        <li class={panel({ marker: "none" })} data-provider={props.provider.id}>
            <div class={styles.row}>
                <div class={styles.grow}>
                    <strong>{props.provider.name}</strong>
                    <div class={styles.muted}>
                        {props.provider.baseUrl} · key …{props.provider.keyHint}
                    </div>
                </div>
                <Show when={props.provider.removed}>
                    <span class={tag({ tone: "muted" })}>Removed</span>
                </Show>
                <Show when={!props.provider.removed}>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "sm" })}
                        onClick={() => setReplacing(true)}
                    >
                        <KeyRound size={14} aria-hidden="true" /> New key
                    </button>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "icon" })}
                        aria-label={`Remove ${props.provider.name}`}
                        onClick={() => setRemoving(true)}
                    >
                        <Trash2 size={16} aria-hidden="true" />
                    </button>
                </Show>
            </div>
            <Show when={replacing()}>
                <form
                    class={styles.inline}
                    onSubmit={(event) => {
                        event.preventDefault();
                        void attempt(setError, async () => {
                            await rpc.api.chat.providers.update({ id: props.provider.id, key: key() });
                            setKey("");
                            setReplacing(false);
                        });
                    }}
                >
                    <label class={`${f.root} ${styles.grow}`}>
                        <span class={f.label}>New key (checked before it is kept)</span>
                        <input
                            {...noAutofill}
                            type="password"
                            value={key()}
                            onInput={(event) => setKey(event.currentTarget.value)}
                        />
                    </label>
                    <button type="submit" class={button({ size: "sm" })}>
                        Save key
                    </button>
                    <button
                        type="button"
                        class={button({ tone: "ghost", size: "sm" })}
                        onClick={() => setReplacing(false)}
                    >
                        Cancel
                    </button>
                </form>
            </Show>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />
            <Show when={removing()}>
                <Modal id="remove-provider" title={`Remove ${props.provider.name}?`} onClose={() => setRemoving(false)}>
                    <p class={styles.hint}>
                        Its key is deleted and its models become inactive. Chats that used them stay readable; to go on
                        with one, you pick another model.
                    </p>
                    <div class={styles.row}>
                        <button
                            id="remove-provider-confirm"
                            type="button"
                            class={button({ tone: "danger" })}
                            onClick={() =>
                                void attempt(setError, async () => {
                                    await rpc.api.chat.providers.remove({ id: props.provider.id });
                                    setRemoving(false);
                                })
                            }
                        >
                            Remove
                        </button>
                        <button type="button" class={button({ tone: "ghost" })} onClick={() => setRemoving(false)}>
                            Cancel
                        </button>
                    </div>
                </Modal>
            </Show>
        </li>
    );
}

/** Adds a provider: a preset (a key to paste) or any OpenAI-compatible address. */
function AddProvider(props: { setup: ChatSetup }) {
    const [preset, setPreset] = createSignal<PresetId | "">(untrack(() => props.setup.presets[0]?.id ?? ""));
    const [name, setName] = createSignal("");
    const [baseUrl, setBaseUrl] = createSignal("");
    const [key, setKey] = createSignal("");
    const [busy, setBusy] = createSignal(false);
    const [error, setError] = createSignal<string | null>(null);
    const f = field();
    async function add(event: SubmitEvent) {
        event.preventDefault();
        setBusy(true);
        await attempt(setError, async () => {
            const chosen = preset();
            await rpc.api.chat.providers.add(
                chosen === ""
                    ? { preset: null, name: name().trim() || undefined, baseUrl: baseUrl(), key: key() }
                    : { preset: chosen, key: key() },
            );
            setKey("");
            setName("");
            setBaseUrl("");
        });
        setBusy(false);
    }
    return (
        <form id="add-provider" class={`${panel()} ${styles.form}`} onSubmit={add}>
            <div class={styles.inline}>
                <label class={f.root}>
                    <span class={f.label}>Provider</span>
                    <select
                        {...noAutofill}
                        id="add-provider-preset"
                        value={preset()}
                        onChange={(event) => setPreset(event.currentTarget.value as PresetId | "")}
                    >
                        {/* `selected` on each: the options are rebuilt when the setup refetches. */}
                        <For each={props.setup.presets}>
                            {(each) => (
                                <option value={each.id} selected={each.id === preset()}>
                                    {each.name}
                                </option>
                            )}
                        </For>
                        <option value="" selected={preset() === ""}>
                            Another address…
                        </option>
                    </select>
                </label>
                <Show when={preset() === ""}>
                    <label class={f.root}>
                        <span class={f.label}>Label</span>
                        <input {...noAutofill} value={name()} onInput={(event) => setName(event.currentTarget.value)} />
                    </label>
                    <label class={`${f.root} ${styles.grow}`}>
                        <span class={f.label}>Base URL</span>
                        <input
                            {...noAutofill}
                            id="add-provider-url"
                            value={baseUrl()}
                            placeholder="https://api.example.com/v1"
                            onInput={(event) => setBaseUrl(event.currentTarget.value)}
                        />
                    </label>
                </Show>
            </div>
            <label class={f.root}>
                <span class={f.label}>API key</span>
                <input
                    {...noAutofill}
                    id="add-provider-key"
                    type="password"
                    value={key()}
                    onInput={(event) => setKey(event.currentTarget.value)}
                />
                <span class={f.hint}>Checked by listing the provider's models, then kept encrypted.</span>
            </label>
            <div class={styles.row}>
                <button type="submit" class={button({ tone: "primary", size: "sm" })} disabled={busy() || key() === ""}>
                    <Plus size={14} aria-hidden="true" /> {busy() ? "Checking…" : "Add provider"}
                </button>
            </div>
            <ErrorLine id="add-provider-error" message={error()} onDismiss={() => setError(null)} />
        </form>
    );
}

/** Adds a model of a provider: from its list, or typed. */
function AddModel(props: { providers: ChatProvider[] }) {
    const live = () => props.providers.filter((provider) => !provider.removed);
    const [providerId, setProviderId] = createSignal(untrack(() => live()[0]?.id ?? ""));
    const [listed, setListed] = createSignal<{ id: string; added: boolean }[] | null>(null);
    const [model, setModel] = createSignal("");
    const [error, setError] = createSignal<string | null>(null);
    const f = field();
    async function load(id: string) {
        setListed(null);
        try {
            setListed(await rpc.api.chat.providers.listed({ id }));
        } catch (caught) {
            setError(messageOf(caught));
        }
    }
    return (
        <form
            id="add-model"
            class={`${panel()} ${styles.form}`}
            onSubmit={(event) => {
                event.preventDefault();
                void attempt(setError, async () => {
                    await rpc.api.chat.models.add({ providerId: providerId(), model: model().trim() });
                    setModel("");
                    if (providerId()) await load(providerId());
                });
            }}
        >
            <div class={styles.inline}>
                <label class={f.root}>
                    <span class={f.label}>Provider</span>
                    <select
                        {...noAutofill}
                        value={providerId()}
                        onChange={(event) => {
                            setProviderId(event.currentTarget.value);
                            setListed(null);
                        }}
                    >
                        <For each={live()}>
                            {(provider) => (
                                <option value={provider.id} selected={provider.id === providerId()}>
                                    {provider.name}
                                </option>
                            )}
                        </For>
                    </select>
                </label>
                <label class={`${f.root} ${styles.grow}`}>
                    <span class={f.label}>Model</span>
                    <input
                        {...noAutofill}
                        id="add-model-id"
                        list="add-model-listed"
                        value={model()}
                        placeholder="Pick from the list, or type its id"
                        onFocus={() => {
                            if (listed() === null && providerId()) void load(providerId());
                        }}
                        onInput={(event) => setModel(event.currentTarget.value)}
                    />
                    <datalist id="add-model-listed">
                        <For each={(listed() ?? []).filter((entry) => !entry.added)}>
                            {(entry) => <option value={entry.id} />}
                        </For>
                    </datalist>
                </label>
                <button type="submit" class={button({ size: "sm" })} disabled={model().trim() === "" || !providerId()}>
                    <Plus size={14} aria-hidden="true" /> Add model
                </button>
            </div>
            <Show when={listed()}>
                {(entries) => (
                    <span class={f.hint}>
                        {entries().length} listed by the provider, {entries().filter((entry) => entry.added).length}{" "}
                        added. A new model starts with vision and tools off.
                    </span>
                )}
            </Show>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />
        </form>
    );
}

/** A model: its name, what it can do, its parameters, removal. */
function ModelRow(props: { model: ChatModel }) {
    const [error, setError] = createSignal<string | null>(null);
    const [name, setName] = createSignal(untrack(() => props.model.name));
    const update = (change: Parameters<typeof rpc.api.chat.models.update>[0]) =>
        void attempt(setError, () => rpc.api.chat.models.update(change));
    const flag = (label: string, checked: boolean, hint: string, set: (value: boolean) => void) => (
        <label class={styles.check} title={hint}>
            <input type="checkbox" checked={checked} onChange={(event) => set(event.currentTarget.checked)} />
            {label}
        </label>
    );
    const f = field();
    return (
        <li class={panel({ marker: "none" })} data-model={props.model.id}>
            <details class={styles.details}>
                <summary class={styles.summary}>
                    <strong>{props.model.name}</strong>
                    <span class={styles.muted}>
                        {props.model.model} · {props.model.providerName}
                    </span>
                    <Show when={props.model.vision}>
                        <span class={tag({ tone: "sky" })}>Vision</span>
                    </Show>
                    <Show when={props.model.tools}>
                        <span class={tag({ tone: "gold" })}>Tools</span>
                    </Show>
                    <Show when={props.model.sendReasoning}>
                        <span class={tag({ tone: "rose" })}>Reasoning back</span>
                    </Show>
                </summary>
                <div class={styles.inline}>
                    <label class={`${f.root} ${styles.grow}`}>
                        <span class={f.label}>Name</span>
                        <input
                            {...noAutofill}
                            value={name()}
                            onInput={(event) => setName(event.currentTarget.value)}
                            onChange={() => update({ id: props.model.id, name: name().trim() || props.model.model })}
                        />
                    </label>
                    <button
                        type="button"
                        class={button({ tone: "danger", size: "sm" })}
                        onClick={() => void attempt(setError, () => rpc.api.chat.models.remove({ id: props.model.id }))}
                    >
                        Remove
                    </button>
                </div>
                <div class={styles.checks}>
                    {flag("Sees images", props.model.vision, "Image tools give it pictures, not only ids", (vision) =>
                        update({ id: props.model.id, vision }),
                    )}
                    {flag("Calls tools", props.model.tools, "Without it, no tools whatever the project says", (tools) =>
                        update({ id: props.model.id, tools }),
                    )}
                    {flag(
                        "Send reasoning back",
                        props.model.sendReasoning,
                        "Earlier replies' reasoning goes back unmodified (GLM's preserved thinking)",
                        (sendReasoning) => update({ id: props.model.id, sendReasoning }),
                    )}
                </div>
                <ParamsEditor
                    id={`model-params-${props.model.id}`}
                    value={props.model.params}
                    onSave={(params) => rpc.api.chat.models.update({ id: props.model.id, params })}
                />
                <ErrorLine message={error()} onDismiss={() => setError(null)} />
            </details>
        </li>
    );
}

/** The model that titles new chats, and its prompt. */
function TitleSettings(props: { setup: ChatSetup }) {
    const [prompt, setPrompt] = createSignal(untrack(() => props.setup.settings.titlePrompt));
    const [error, setError] = createSignal<string | null>(null);
    const [saved, setSaved] = createSignal(false);
    const f = field();
    const active = () => props.setup.models.filter((model) => model.active);
    return (
        <div class={`${panel()} ${styles.form}`}>
            <label class={f.root}>
                <span class={f.label}>Title model</span>
                <select
                    {...noAutofill}
                    id="title-model"
                    value={props.setup.settings.titleModelId ?? ""}
                    onChange={(event) =>
                        void attempt(setError, () =>
                            rpc.api.chat.updateSettings({ titleModelId: event.currentTarget.value || null }),
                        )
                    }
                >
                    {/* `selected` on each: the options are rebuilt when the setup refetches after a change. */}
                    <option value="" selected={props.setup.settings.titleModelId === null}>
                        None: the first message's start
                    </option>
                    <For each={active()}>
                        {(model) => (
                            <option value={model.id} selected={model.id === props.setup.settings.titleModelId}>
                                {modelLabel(model)}
                            </option>
                        )}
                    </For>
                </select>
            </label>
            <label class={f.root}>
                <span class={f.label}>Its prompt (empty for the default)</span>
                <textarea
                    {...noAutofill}
                    rows={3}
                    value={prompt()}
                    placeholder="Write a short title, at most six words, for the conversation below…"
                    onInput={(event) => {
                        setPrompt(event.currentTarget.value);
                        setSaved(false);
                    }}
                />
            </label>
            <div class={styles.row}>
                <button
                    type="button"
                    class={button({ size: "sm" })}
                    onClick={() =>
                        void attempt(setError, async () => {
                            await rpc.api.chat.updateSettings({ titlePrompt: prompt() });
                            setSaved(true);
                        })
                    }
                >
                    Save prompt
                </button>
                <Show when={saved()}>
                    <span class={styles.muted}>Saved.</span>
                </Show>
            </div>
            <ErrorLine message={error()} onDismiss={() => setError(null)} />
        </div>
    );
}

/** /chat/settings: providers and their keys, the models added, and the title model. */
export default function ChatSettingsPage() {
    // Out here, with a <Loading> inside: the forms below seed their fields from it.
    const setup = createLiveQuery(rpc, "chat.setup");
    return (
        <Loading fallback={<p>Loading…</p>}>
            <Settings setup={setup()} />
        </Loading>
    );
}

function Settings(props: { setup: ChatSetup }) {
    const setup = () => props.setup;
    const live = () => setup().providers.filter((provider) => !provider.removed);
    const activeModels = () => setup().models.filter((model) => model.active);
    const inactiveModels = () => setup().models.filter((model) => !model.active);
    return (
        <section class={styles.page}>
            <Title>Providers and models · numsgil.co</Title>
            <Link href="/chat" class={styles.back}>
                <ArrowLeft size={14} aria-hidden="true" /> Chat
            </Link>
            <h2 class={styles.title}>Providers and models</h2>
            <Show when={!setup().canStoreKeys}>
                <p class={styles.hint}>This server has no CHAT_SECRET: it cannot keep provider keys yet.</p>
            </Show>

            <section class={styles.section} aria-labelledby="providers-heading">
                <h3 id="providers-heading" class={styles.heading}>
                    Providers
                </h3>
                <Show when={setup().providers.length > 0}>
                    <ul id="providers" class={styles.list}>
                        <For each={setup().providers} keyed={(provider) => provider.id}>
                            {(provider) => <ProviderRow provider={provider()} />}
                        </For>
                    </ul>
                </Show>
                <AddProvider setup={setup()} />
            </section>

            <section class={styles.section} aria-labelledby="models-heading">
                <h3 id="models-heading" class={styles.heading}>
                    Models
                </h3>
                <p class={styles.hint}>
                    Only the models added here show in chats. What each can do is set by hand: providers do not say.
                </p>
                <Show when={live().length > 0} fallback={<p class={styles.hint}>Add a provider first.</p>}>
                    <AddModel providers={setup().providers} />
                </Show>
                <ul id="models" class={styles.list}>
                    <For each={activeModels()} keyed={(model) => model.id}>
                        {(model) => <ModelRow model={model()} />}
                    </For>
                </ul>
                <Show when={inactiveModels().length > 0}>
                    <details>
                        <summary class={styles.muted}>Inactive ({inactiveModels().length})</summary>
                        <ul class={styles.list}>
                            <For each={inactiveModels()} keyed={(model) => model.id}>
                                {(model) => <li class={styles.muted}>{modelLabel(model())}</li>}
                            </For>
                        </ul>
                    </details>
                </Show>
            </section>

            <section class={styles.section} aria-labelledby="titles-heading">
                <h3 id="titles-heading" class={styles.heading}>
                    Chat titles
                </h3>
                <TitleSettings setup={setup()} />
            </section>
        </section>
    );
}
