import { Search } from "@lucide/solid";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button, field } from "@/styled-system/recipes";
import type { CharacterDetail } from "@/server/rules/characters.ts";
import type { SpellListItem } from "@/server/rules/spells.ts";
import { rpc } from "@/app/rpc.ts";
import { levelLabel, messageOf, SPELL_LEVELS } from "./characters.ts";
import { listStyles } from "./list-page.tsx";
import { Modal } from "../../_parts/modal.tsx";
import { schoolTag } from "./tones.ts";

// Finding spells to add to a spellbook, as the old app's AddSpellsModal: by name, from the
// character's own lists (its class, domains, bloodline...) unless asked otherwise, at the levels
// it has slots for.

const RESULT_LIMIT = 50;

const styles = {
    search: css({ position: "relative" }),
    tools: css({ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "3" }),
    check: css({ display: "flex", alignItems: "center", gap: "2", fontSize: "sm" }),
    level: css({ width: "[10rem]" }),
    results: css({ display: "grid", gap: "1", listStyle: "none", padding: "0", margin: "0" }),
    row: css({
        display: "flex",
        alignItems: "center",
        gap: "3",
        paddingBlock: "1.5",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    badge: css({ textStyle: "mono", fontWeight: "bold", color: "accent", width: "5", textAlign: "center" }),
    name: css({ flex: "1", minWidth: "0", display: "grid", gap: "0.5", fontWeight: "semibold" }),
    note: css({ color: "muted", fontSize: "sm", textAlign: "center", margin: "0", paddingBlock: "4" }),
    error: css({ color: "danger", fontSize: "sm", margin: "0" }),
};

type SourceIds = Record<"domain" | "subdomain" | "bloodline" | "patron" | "mystery" | "discipline", string[]>;

/** The ids of the character's sources by type; a subdomain also brings its domain. */
function sourceIds(character: CharacterDetail): SourceIds {
    const ids: SourceIds = { domain: [], subdomain: [], bloodline: [], patron: [], mystery: [], discipline: [] };
    for (const src of character.sources) {
        ids[src.type].push(src.sourceId);
        if (src.domainId) ids.domain.push(src.domainId);
    }
    for (const type of Object.keys(ids) as (keyof SourceIds)[]) ids[type] = [...new Set(ids[type])];
    return ids;
}

/**
 * The levels the character has slots for: cantrips always (spontaneous casters cast them at will,
 * so their count is often left at 0); no slots set at all means every level.
 */
const castableLevels = (slots: number[]): number[] =>
    slots.some((n) => n > 0) ? slots.flatMap((n, level) => (level === 0 || n > 0 ? [level] : [])) : [];

export function AddSpells(props: {
    character: CharacterDetail;
    onClose: () => void;
    onAdd: (spellId: string, level: number) => Promise<void>;
}) {
    const [typed, setTyped] = createSignal("");
    const [name, setName] = createSignal("");
    const [ownLists, setOwnLists] = createSignal(true);
    /** null: every level the character can cast. */
    const [levelFilter, setLevelFilter] = createSignal<number | null>(null);
    const [results, setResults] = createSignal<{ data: SpellListItem[]; total: number } | null>(null);
    const [error, setError] = createSignal<string | null>(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    onCleanup(() => clearTimeout(timer));

    const query = createMemo(() => {
        const own = ownLists();
        return {
            name: name() || undefined,
            levels: levelFilter() === null ? castableLevels(props.character.slots) : [levelFilter() ?? 0],
            ...(own ? { class: [props.character.classId], ...sourceIds(props.character) } : {}),
            sort: own ? ("level" as const) : ("name" as const),
            limit: RESULT_LIMIT,
        };
    });

    // Only the newest search's answer is shown.
    let asked = 0;
    createEffect(
        () => JSON.stringify(query()),
        () => {
            const mine = ++asked;
            setError(null);
            rpc.api.rules.spells.search(query()).then(
                (found) => {
                    if (mine === asked) setResults(found);
                },
                (caught: unknown) => {
                    if (mine === asked) setError(messageOf(caught));
                },
            );
        },
    );

    const known = createMemo(() => new Set(props.character.spells.map((spell) => spell.id)));
    const f = field();

    return (
        <Modal id="add-spells" title={`Add spells to ${props.character.name}`} onClose={props.onClose}>
            <div class={styles.search}>
                <Search size={16} class={listStyles.searchIcon} aria-hidden="true" />
                <input
                    {...noAutofill}
                    id="add-spells-search"
                    class={listStyles.searchInput}
                    type="text"
                    placeholder="Search spells…"
                    aria-label="Search spells by name"
                    autocomplete="off"
                    value={typed()}
                    onInput={(event) => {
                        const value = event.currentTarget.value;
                        setTyped(value);
                        clearTimeout(timer);
                        timer = setTimeout(() => setName(value.trim()), 300);
                    }}
                />
            </div>
            <div class={styles.tools}>
                <label class={styles.check}>
                    <input
                        id="add-spells-own"
                        type="checkbox"
                        checked={ownLists()}
                        onChange={(event) => setOwnLists(event.currentTarget.checked)}
                    />
                    {props.character.sources.length > 0
                        ? `${props.character.className} & feature lists only`
                        : `${props.character.className} list only`}
                </label>
                <select
                    {...noAutofill}
                    id="add-spells-level"
                    class={styles.level}
                    aria-label="Spell level"
                    value={levelFilter() === null ? "all" : String(levelFilter())}
                    onChange={(event) => {
                        const value = event.currentTarget.value;
                        setLevelFilter(value === "all" ? null : Number(value));
                    }}
                >
                    <option value="all">Castable levels</option>
                    <For each={SPELL_LEVELS}>{(level) => <option value={level}>{levelLabel(level)}</option>}</For>
                </select>
            </div>
            <Show when={error()}>{(message) => <p class={styles.error}>{message()}</p>}</Show>
            <Show when={results()} fallback={<p class={styles.note}>Loading…</p>}>
                {(found) => (
                    <Show when={found().data.length > 0} fallback={<p class={styles.note}>No spells found.</p>}>
                        <ul id="add-spells-results" class={styles.results}>
                            <For each={found().data}>
                                {(spell) => {
                                    const level = () => spell.level ?? levelFilter() ?? 0;
                                    const added = () => known().has(spell.id);
                                    return (
                                        <li class={styles.row}>
                                            <span class={styles.badge} title="Spell level">
                                                {level()}
                                            </span>
                                            <span class={styles.name}>
                                                {spell.name}
                                                <Show when={spell.school}>
                                                    {(school) => (
                                                        <span>
                                                            <span class={schoolTag(school())}>{school()}</span>
                                                        </span>
                                                    )}
                                                </Show>
                                            </span>
                                            <button
                                                type="button"
                                                class={button({ size: "sm" })}
                                                disabled={added()}
                                                aria-label={added() ? `${spell.name} added` : `Add ${spell.name}`}
                                                onClick={() => void props.onAdd(spell.id, level())}
                                            >
                                                {added() ? "Added" : "Add"}
                                            </button>
                                        </li>
                                    );
                                }}
                            </For>
                        </ul>
                        <Show when={found().total > found().data.length}>
                            <p class={f.hint}>
                                Showing {found().data.length} of {found().total}: refine the search.
                            </p>
                        </Show>
                    </Show>
                )}
            </Show>
        </Modal>
    );
}
