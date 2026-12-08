import { Minus, Plus, X } from "@lucide/solid";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { alert, button, field, tag } from "@/styled-system/recipes";
import type { SourceType } from "@/server/rules/character-sources.ts";
import type { CharacterDetail } from "@/server/rules/characters.ts";
import type { RuleLookups } from "@/server/rules/lookups.ts";
import { rpc } from "@/app/rpc.ts";
import {
    isSpontaneousClass,
    levelLabel,
    messageOf,
    SOURCE_TYPE_LABELS,
    sourceLabel,
    SPELL_LEVELS,
} from "./characters.ts";
import { Modal } from "../../_parts/modal.tsx";

// Creating or editing a character, as the old app's CharacterForm: name, class and level, how it
// casts, what grants it spells (domains, bloodlines...), and its spells per day.

const MAX_SLOTS = 20;

const styles = {
    form: css({ display: "grid", gap: "5" }),
    row: css({ display: "grid", gap: "3", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }),
    choice: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    pickRow: css({ display: "flex", gap: "2", "& select:first-child": { width: "[9rem]", flexShrink: "0" } }),
    picked: css({ display: "flex", flexWrap: "wrap", gap: "1" }),
    removable: css({ gap: "1" }),
    slots: css({
        display: "grid",
        gap: "3",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        sm: { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
    }),
    stepper: css({ display: "flex", gap: "1", alignItems: "stretch" }),
    count: css({ textAlign: "center", paddingInline: "1", minWidth: "0" }),
    actions: css({ display: "flex", justifyContent: "space-between", gap: "2", alignItems: "center" }),
    hint: css({ fontSize: "xs", color: "muted", margin: "0" }),
};

interface SourceEntry {
    type: SourceType;
    sourceId: string;
    domainId: string | null;
    label: string;
}

const SOURCE_TYPES = Object.keys(SOURCE_TYPE_LABELS) as SourceType[];
const PLAIN_LISTS = {
    domain: "domains",
    bloodline: "bloodlines",
    patron: "patrons",
    mystery: "mysteries",
    discipline: "disciplines",
} as const satisfies Record<Exclude<SourceType, "subdomain">, keyof RuleLookups>;

/** Domains, subdomains, bloodlines...: any number, any mix (archetypes mix them). */
function SourcePicker(props: { value: SourceEntry[]; onChange: (value: SourceEntry[]) => void }) {
    const lookups = createLiveQuery(rpc, "rules.lookups");
    const [type, setType] = createSignal<SourceType>("domain");
    const f = field();

    /** A subdomain's option carries its domain: "<subdomain id>|<domain id>". */
    function add(value: string) {
        const all = lookups();
        let entry: SourceEntry | null = null;
        if (type() === "subdomain") {
            const [subdomainId, domainId] = value.split("|");
            const domain = all.domains.find((d) => d.id === domainId);
            const subdomain = domain?.subdomains.find((s) => s.id === subdomainId);
            if (domain && subdomain) {
                entry = {
                    type: "subdomain",
                    sourceId: subdomain.id,
                    domainId: domain.id,
                    label: sourceLabel(subdomain.name, "subdomain", domain.name),
                };
            }
        } else {
            const kind = type() as Exclude<SourceType, "subdomain">;
            const item = all[PLAIN_LISTS[kind]].find((i) => i.id === value);
            if (item) entry = { type: kind, sourceId: item.id, domainId: null, label: sourceLabel(item.name, kind) };
        }
        const duplicate = (e: SourceEntry) =>
            props.value.some((v) => v.type === e.type && v.sourceId === e.sourceId && v.domainId === e.domainId);
        if (entry && !duplicate(entry)) props.onChange([...props.value, entry]);
    }

    return (
        <div class={f.root}>
            <label class={f.label} for="character-source">
                Domains, bloodlines…
            </label>
            <div class={styles.pickRow}>
                <select
                    {...noAutofill}
                    aria-label="Kind"
                    value={type()}
                    onChange={(event) => setType(event.currentTarget.value as SourceType)}
                >
                    <For each={SOURCE_TYPES}>{(kind) => <option value={kind}>{SOURCE_TYPE_LABELS[kind]}</option>}</For>
                </select>
                <Loading fallback={<select disabled />}>
                    <select
                        {...noAutofill}
                        id="character-source"
                        onChange={(event) => {
                            const picked = event.currentTarget.value;
                            event.currentTarget.value = "";
                            if (picked) add(picked);
                        }}
                    >
                        <option value="">Add a {type()}…</option>
                        <Show
                            when={type() === "subdomain"}
                            fallback={
                                <For each={lookups()[PLAIN_LISTS[type() as Exclude<SourceType, "subdomain">]]}>
                                    {(item) => <option value={item.id}>{item.name}</option>}
                                </For>
                            }
                        >
                            <For each={lookups().domains.filter((domain) => domain.subdomains.length > 0)}>
                                {(domain) => (
                                    <optgroup label={domain.name}>
                                        <For each={domain.subdomains}>
                                            {(subdomain) => (
                                                <option value={`${subdomain.id}|${domain.id}`}>{subdomain.name}</option>
                                            )}
                                        </For>
                                    </optgroup>
                                )}
                            </For>
                        </Show>
                    </select>
                </Loading>
            </div>
            <Show
                when={props.value.length > 0}
                fallback={
                    <p class={styles.hint}>None. Clerics usually have two domains; archetypes can add anything.</p>
                }
            >
                <div class={styles.picked}>
                    <For each={props.value}>
                        {(entry, index) => (
                            <button
                                type="button"
                                class={`${tag({ tone: "rose" })} ${styles.removable}`}
                                aria-label={`Remove ${entry.label}`}
                                onClick={() => props.onChange(props.value.filter((_, i) => i !== index()))}
                            >
                                {entry.label} <X size={12} aria-hidden="true" />
                            </button>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}

/** Big − and + around the count: easy to hit on a phone. */
function SlotStepper(props: { level: number; value: number; onChange: (value: number) => void }) {
    const f = field();
    const name = () => levelLabel(props.level).toLowerCase();
    const clamp = (n: number) => Math.max(0, Math.min(MAX_SLOTS, Number.isFinite(n) ? Math.round(n) : 0));
    return (
        <div class={f.root}>
            <label class={f.label} for={`slots-${props.level}`}>
                {levelLabel(props.level)}
            </label>
            <div class={styles.stepper}>
                <button
                    type="button"
                    class={button({ size: "icon" })}
                    aria-label={`Fewer ${name()} slots`}
                    disabled={props.value <= 0}
                    onClick={() => props.onChange(props.value - 1)}
                >
                    <Minus size={18} aria-hidden="true" />
                </button>
                <input
                    {...noAutofill}
                    id={`slots-${props.level}`}
                    class={styles.count}
                    type="number"
                    inputmode="numeric"
                    min="0"
                    max={MAX_SLOTS}
                    value={props.value}
                    onChange={(event) => {
                        const value = clamp(event.currentTarget.valueAsNumber);
                        event.currentTarget.value = String(value);
                        props.onChange(value);
                    }}
                />
                <button
                    type="button"
                    class={button({ size: "icon" })}
                    aria-label={`More ${name()} slots`}
                    disabled={props.value >= MAX_SLOTS}
                    onClick={() => props.onChange(props.value + 1)}
                >
                    <Plus size={18} aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}

/**
 * The form, in a modal. Without `character` it creates one; `onSaved` gets the saved character's
 * id. `onDeleted` is called after a delete (editing only).
 */
export function CharacterForm(props: {
    character?: CharacterDetail;
    onClose: () => void;
    onSaved: (id: string) => void;
    onDeleted?: () => void;
}) {
    const lookups = createLiveQuery(rpc, "rules.lookups");
    const editing = props.character;
    const [name, setName] = createSignal(editing?.name ?? "");
    const [classId, setClassId] = createSignal(editing?.classId ?? "");
    const [level, setLevel] = createSignal(editing?.level ?? 1);
    const [prepared, setPrepared] = createSignal(editing?.prepared ?? true);
    const [slots, setSlots] = createSignal<number[]>(editing ? [...editing.slots] : SPELL_LEVELS.map(() => 0));
    const [sources, setSources] = createSignal<SourceEntry[]>(
        editing?.sources.map((src) => ({
            type: src.type,
            sourceId: src.sourceId,
            domainId: src.domainId,
            label: sourceLabel(src.name, src.type, src.domainName),
        })) ?? [],
    );
    const [busy, setBusy] = createSignal(false);
    const [confirmDelete, setConfirmDelete] = createSignal(false);
    const [error, setError] = createSignal<string | null>(null);
    const valid = createMemo(() => name().trim() !== "" && classId() !== "");
    const f = field();

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError(null);
        try {
            await action();
        } catch (caught) {
            setError(messageOf(caught));
            setBusy(false);
        }
    }

    function submit() {
        if (!valid() || busy()) return;
        const fields = {
            name: name().trim(),
            classId: classId(),
            level: level(),
            prepared: prepared(),
            slots: slots(),
            sources: sources().map(({ type, sourceId, domainId }) => ({ type, sourceId, domainId })),
        };
        void run(async () => {
            const saved = editing
                ? await rpc.api.characters.update({ id: editing.id, ...fields })
                : await rpc.api.characters.create(fields);
            props.onSaved(saved.id);
        });
    }

    return (
        <Modal id="character-form" title={editing ? "Edit character" : "New character"} onClose={props.onClose}>
            <form
                class={styles.form}
                onSubmit={(event) => {
                    event.preventDefault();
                    submit();
                }}
            >
                <div class={f.root}>
                    <label class={f.label} for="character-name">
                        Name
                    </label>
                    <input
                        {...noAutofill}
                        id="character-name"
                        required
                        maxlength={80}
                        value={name()}
                        onInput={(event) => setName(event.currentTarget.value)}
                    />
                </div>
                <div class={styles.row}>
                    <div class={f.root}>
                        <label class={f.label} for="character-class">
                            Class
                        </label>
                        <Loading fallback={<select id="character-class" disabled />}>
                            <select
                                {...noAutofill}
                                id="character-class"
                                required
                                value={classId()}
                                onChange={(event) => {
                                    const id = event.currentTarget.value;
                                    setClassId(id);
                                    const className = lookups().classes.find((c) => c.id === id)?.name ?? "";
                                    setPrepared(!isSpontaneousClass(className));
                                }}
                            >
                                <option value="">Choose a class…</option>
                                <For each={lookups().classes}>
                                    {(item) => (
                                        <option value={item.id} selected={item.id === classId()}>
                                            {item.name}
                                        </option>
                                    )}
                                </For>
                            </select>
                        </Loading>
                    </div>
                    <div class={f.root}>
                        <label class={f.label} for="character-level">
                            Class level
                        </label>
                        <input
                            {...noAutofill}
                            id="character-level"
                            type="number"
                            inputmode="numeric"
                            min="1"
                            max="20"
                            value={level()}
                            onChange={(event) => {
                                const n = event.currentTarget.valueAsNumber;
                                const value = Math.max(1, Math.min(20, Number.isFinite(n) ? Math.round(n) : 1));
                                event.currentTarget.value = String(value);
                                setLevel(value);
                            }}
                        />
                    </div>
                </div>
                <div class={styles.choice} role="group" aria-label="How it casts">
                    <button
                        type="button"
                        class={prepared() ? button({ tone: "primary", size: "sm" }) : button({ size: "sm" })}
                        aria-pressed={prepared() ? "true" : "false"}
                        onClick={() => setPrepared(true)}
                    >
                        Prepares spells
                    </button>
                    <button
                        type="button"
                        class={prepared() ? button({ size: "sm" }) : button({ tone: "primary", size: "sm" })}
                        aria-pressed={prepared() ? "false" : "true"}
                        onClick={() => setPrepared(false)}
                    >
                        Casts spontaneously
                    </button>
                </div>
                <SourcePicker value={sources()} onChange={setSources} />
                <div class={f.root}>
                    <span class={f.label}>Spells per day</span>
                    <p class={styles.hint}>
                        Including bonus spells from your ability score. Cantrips are cast at will.
                    </p>
                    <div class={styles.slots}>
                        <For each={SPELL_LEVELS.filter((n) => n > 0)}>
                            {(n) => (
                                <SlotStepper
                                    level={n}
                                    value={slots()[n] ?? 0}
                                    onChange={(value) => setSlots(slots().map((old, i) => (i === n ? value : old)))}
                                />
                            )}
                        </For>
                    </div>
                </div>
                <Show when={error()}>
                    {(message) => (
                        <div class={alert({ tone: "danger" }).root} role="alert">
                            {message()}
                        </div>
                    )}
                </Show>
                <div class={styles.actions}>
                    <Show when={editing && props.onDeleted} fallback={<span />}>
                        <button
                            type="button"
                            class={button({ tone: "danger", size: "sm" })}
                            disabled={busy()}
                            onClick={() => {
                                if (!editing) return;
                                if (!confirmDelete()) return setConfirmDelete(true);
                                void run(async () => {
                                    await rpc.api.characters.remove({ id: editing.id });
                                    props.onDeleted?.();
                                });
                            }}
                        >
                            {confirmDelete() ? "Really delete?" : "Delete"}
                        </button>
                    </Show>
                    <button type="submit" class={button({ tone: "primary" })} disabled={!valid() || busy()}>
                        {editing ? "Save" : "Create"}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
