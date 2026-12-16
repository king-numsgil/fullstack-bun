// One level of inference parameters (a model's, a project's or a chat's): each field empty to
// leave it to the level before, whose value shows as the placeholder with where it comes from.
import { createSignal, For, Show, untrack } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button, field } from "@/styled-system/recipes";
import type { Params } from "@/server/chat/params.ts";
import { REASONING_EFFORTS, type ReasoningEffort } from "@/app/chat-params.ts";

/** The numeric parameters, in the order shown. */
const NUMBERS = [
    { key: "temperature", label: "Temperature", step: "0.05" },
    { key: "top_p", label: "Top P", step: "0.01" },
    { key: "top_k", label: "Top K", step: "1" },
    { key: "min_p", label: "Min P", step: "0.01" },
    { key: "max_tokens", label: "Max tokens", step: "1" },
    { key: "frequency_penalty", label: "Frequency penalty", step: "0.05" },
    { key: "presence_penalty", label: "Presence penalty", step: "0.05" },
    { key: "repetition_penalty", label: "Repetition penalty", step: "0.01" },
    { key: "seed", label: "Seed", step: "1" },
] as const;

type NumberKey = (typeof NUMBERS)[number]["key"];

/** A value set below this level, and which level set it. */
export type Inherited = Partial<Record<NumberKey | "stop" | "reasoning_effort", { value: string; from: string }>>;

const isEffort = (value: string): value is ReasoningEffort => (REASONING_EFFORTS as readonly string[]).includes(value);

const styles = {
    form: css({ display: "grid", gap: "4" }),
    grid: css({
        display: "grid",
        gap: "3",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 11rem), 1fr))",
    }),
    from: css({ color: "muted", fontSize: "xs" }),
    extra: css({ fontFamily: "mono", fontSize: "sm", minHeight: "[6rem]" }),
    actions: css({ display: "flex", gap: "2", alignItems: "center", flexWrap: "wrap" }),
    error: css({ color: "danger", fontSize: "sm" }),
};

/** What was typed, as a level's parameters; an error message when it is not. */
function readForm(numbers: Record<string, string>, effort: string, stop: string, extra: string): Params | string {
    const params: Params = {};
    if (isEffort(effort)) params.reasoning_effort = effort;
    for (const { key, label } of NUMBERS) {
        const text = (numbers[key] ?? "").trim();
        if (text === "") continue;
        const value = Number(text);
        if (!Number.isFinite(value)) return `${label} is not a number`;
        params[key] = value;
    }
    const stops = stop
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
    if (stops.length > 0) params.stop = stops;
    if (extra.trim() !== "") {
        let parsed: unknown;
        try {
            parsed = JSON.parse(extra);
        } catch {
            return "Extra is not valid JSON";
        }
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
            return 'Extra must be a JSON object, like { "thinking": { "type": "enabled" } }';
        }
        params.extra = parsed as Record<string, unknown>;
    }
    return params;
}

/**
 * The form. `inherited` gives each field's placeholder; `onSave` gets the level's parameters
 * (only what is filled in) and may throw, shown under the form.
 */
export function ParamsEditor(props: {
    id: string;
    value: Params;
    inherited?: Inherited;
    onSave: (params: Params) => Promise<unknown>;
}) {
    // Read once, untracked: the form starts from it, and later changes do not overwrite typing.
    const value = untrack(() => props.value);
    const initial = Object.fromEntries(
        NUMBERS.map(({ key }) => [key, value[key] === undefined ? "" : String(value[key])]),
    );
    const [numbers, setNumbers] = createSignal<Record<string, string>>(initial);
    const [effort, setEffort] = createSignal<string>(value.reasoning_effort ?? "");
    const [stop, setStop] = createSignal((value.stop ?? []).join("\n"));
    const [extra, setExtra] = createSignal(value.extra ? JSON.stringify(value.extra, null, 2) : "");
    const [error, setError] = createSignal<string | null>(null);
    const [saved, setSaved] = createSignal(false);
    const f = field();

    async function save(event: SubmitEvent) {
        event.preventDefault();
        setSaved(false);
        const params = readForm(numbers(), effort(), stop(), extra());
        if (typeof params === "string") {
            setError(params);
            return;
        }
        setError(null);
        try {
            await props.onSave(params);
            setSaved(true);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Not saved");
        }
    }

    return (
        <form id={props.id} class={styles.form} onSubmit={save}>
            <div class={styles.grid}>
                <For each={NUMBERS}>
                    {(entry) => {
                        const inherited = () => props.inherited?.[entry.key];
                        return (
                            <label class={f.root}>
                                <span class={f.label}>{entry.label}</span>
                                <input
                                    {...noAutofill}
                                    name={entry.key}
                                    type="number"
                                    step={entry.step}
                                    value={numbers()[entry.key] ?? ""}
                                    placeholder={inherited()?.value ?? ""}
                                    onInput={(event) =>
                                        setNumbers({ ...numbers(), [entry.key]: event.currentTarget.value })
                                    }
                                />
                                <Show when={inherited()}>
                                    {(from) => <span class={styles.from}>{from().from}</span>}
                                </Show>
                            </label>
                        );
                    }}
                </For>
                <label class={f.root}>
                    <span class={f.label}>Reasoning effort</span>
                    <select
                        {...noAutofill}
                        name="reasoning_effort"
                        value={effort()}
                        onChange={(event) => setEffort(event.currentTarget.value)}
                    >
                        <option value="" selected={effort() === ""}>
                            {props.inherited?.reasoning_effort
                                ? `${props.inherited.reasoning_effort.value} (inherited)`
                                : "Not sent"}
                        </option>
                        <For each={REASONING_EFFORTS}>
                            {(level) => (
                                <option value={level} selected={effort() === level}>
                                    {level}
                                </option>
                            )}
                        </For>
                    </select>
                    <Show
                        when={props.inherited?.reasoning_effort}
                        fallback={<span class={styles.from}>GLM-5.3 and 5.4: low, high or max</span>}
                    >
                        {(from) => <span class={styles.from}>{from().from}</span>}
                    </Show>
                </label>
            </div>
            <label class={f.root}>
                <span class={f.label}>Stop sequences, one per line</span>
                <textarea
                    {...noAutofill}
                    name="stop"
                    rows={2}
                    value={stop()}
                    placeholder={props.inherited?.stop?.value ?? ""}
                    onInput={(event) => setStop(event.currentTarget.value)}
                />
            </label>
            <label class={f.root}>
                <span class={f.label}>Extra, sent as is (JSON)</span>
                <textarea
                    {...noAutofill}
                    name="extra"
                    class={styles.extra}
                    value={extra()}
                    placeholder='{ "thinking": { "type": "enabled" } }'
                    onInput={(event) => setExtra(event.currentTarget.value)}
                />
                <span class={f.hint}>Merged over the levels before, key by key, then into the request.</span>
            </label>
            <div class={styles.actions}>
                <button type="submit" class={button({ tone: "primary", size: "sm" })}>
                    Save parameters
                </button>
                <Show when={saved()}>
                    <span class={styles.from}>Saved.</span>
                </Show>
                <Show when={error()}>{(message) => <span class={styles.error}>{message()}</span>}</Show>
            </div>
        </form>
    );
}

/** The placeholders for a level, from the levels before it (earliest first). */
export function inheritedFrom(levels: { name: string; params: Params }[]): Inherited {
    const inherited: Inherited = {};
    for (const level of levels) {
        for (const { key } of NUMBERS) {
            const value = level.params[key];
            if (value !== undefined) inherited[key] = { value: String(value), from: `from the ${level.name}` };
        }
        if (level.params.stop) inherited.stop = { value: level.params.stop.join("\n"), from: `from the ${level.name}` };
        if (level.params.reasoning_effort) {
            inherited.reasoning_effort = { value: level.params.reasoning_effort, from: `from the ${level.name}` };
        }
    }
    return inherited;
}
