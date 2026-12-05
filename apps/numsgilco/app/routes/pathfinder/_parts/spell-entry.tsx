import { Title } from "@solidjs/meta";
import { BookmarkPlus } from "@lucide/solid";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { Menu } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { button, menu, tag } from "@/styled-system/recipes";
import type { SpellDetail } from "@/server/rules/spells.ts";
import { rpc } from "@/app/rpc.ts";
import { levelLabel, messageOf, spellLevelFor } from "./characters.ts";
import { DetailDialog } from "./detail.tsx";
import { entryStyles, Fact, Prose, Section, SourceLine } from "./entry.tsx";
import { schoolTag } from "./tones.ts";

// A spell, in a dialog over the list it was opened from: the spell list, or a spellbook.

const styles = {
    levels: css({
        display: "grid",
        gridTemplateColumns: "auto minmax(0, 1fr)",
        columnGap: "3",
        rowGap: "1.5",
        alignItems: "baseline",
        margin: "0",
        fontSize: "sm",
    }),
    level: css({ textStyle: "mono", fontWeight: "bold", color: "accent", textAlign: "center" }),
    source: css({ textStyle: "label", fontSize: "xs", color: "muted" }),
    add: css({ marginInlineStart: "auto", display: "flex", alignItems: "center", gap: "2" }),
    added: css({ fontSize: "xs", color: "accent", margin: "0" }),
    failed: css({ fontSize: "xs", color: "danger", margin: "0" }),
    dim: css({ color: "muted" }),
};

type Listing = { name: string; level: number; note: string | null };
type Granted = Listing & { classLevel: number };

/** "Air 7 — air only": a list entry's qualifier, if any. */
const withNote = (text: string, note: string | null) => (note ? `${text} — ${note}` : text);
const listed = (entry: Listing) => withNote(`${entry.name} ${entry.level}`, entry.note);
/** Bloodlines, patrons, mysteries and disciplines grant a spell at a class level of their own. */
const granted = (entry: Granted) =>
    withNote(`${entry.name} ${entry.level} (class level ${entry.classLevel})`, entry.note);

/** One row per spell level for classes ("2 · Cleric, Wizard"), then one per other kind of list. */
function Levels(props: { spell: SpellDetail }) {
    const classRows = createMemo(() => {
        const byLevel = new Map<number, string[]>();
        for (const entry of props.spell.classes)
            byLevel.set(entry.level, [...(byLevel.get(entry.level) ?? []), entry.name]);
        return [...byLevel.entries()].sort(([a], [b]) => a - b);
    });
    const otherRows = createMemo(() =>
        (
            [
                ["Domain", props.spell.domains.map(listed)],
                ["Subdomain", props.spell.subdomains.map(listed)],
                ["Bloodline", props.spell.bloodlines.map(granted)],
                ["Patron", props.spell.patrons.map(granted)],
                ["Mystery", props.spell.mysteries.map(granted)],
                ["Discipline", props.spell.disciplines.map(granted)],
            ] as const
        ).filter(([, values]) => values.length > 0),
    );
    return (
        <Show when={classRows().length > 0 || otherRows().length > 0}>
            <Section label="Level">
                <dl class={styles.levels}>
                    <For each={classRows()}>
                        {([level, names]) => (
                            <>
                                <dt class={styles.level}>{level}</dt>
                                <dd class={css({ margin: "0" })}>{[...names].sort().join(", ")}</dd>
                            </>
                        )}
                    </For>
                    <For each={otherRows()}>
                        {([label, values]) => (
                            <>
                                <dt class={styles.source}>{label}</dt>
                                <dd class={css({ margin: "0" })}>{values.join(", ")}</dd>
                            </>
                        )}
                    </For>
                </dl>
            </Section>
        </Show>
    );
}

/** The caller's characters, in a menu: one adds the spell to its spellbook, at its level there. */
function AddToSpellbook(props: { spell: SpellDetail }) {
    const characters = createLiveQuery(rpc, "characters.list");
    const [status, setStatus] = createSignal<{ ok: boolean; text: string } | null>(null);
    const m = menu();
    async function add(character: { id: string; name: string; classId: string }) {
        const level = spellLevelFor(props.spell, character.classId);
        setStatus(null);
        try {
            await rpc.api.characters.spells.set({ id: character.id, spellId: props.spell.id, level });
            setStatus({ ok: true, text: `Added to ${character.name} (${levelLabel(level).toLowerCase()})` });
        } catch (error) {
            setStatus({ ok: false, text: messageOf(error) });
        }
    }
    return (
        <div class={styles.add}>
            <Show when={status()}>
                {(shown) => (
                    <p class={shown().ok ? styles.added : styles.failed} role="status">
                        {shown().text}
                    </p>
                )}
            </Show>
            <Menu
                id="add-to-spellbook"
                align="end"
                class={button({ size: "sm" })}
                trigger={
                    <>
                        <BookmarkPlus size={16} aria-hidden="true" /> Add to spellbook
                    </>
                }
            >
                <Loading fallback={<div class={m.heading}>Loading…</div>}>
                    <Show when={characters().length > 0} fallback={<div class={m.heading}>No characters yet</div>}>
                        <div class={m.heading}>Add to</div>
                        <For each={characters()}>
                            {(character) => (
                                <button type="button" class={m.item} onClick={() => void add(character)}>
                                    {character.name}{" "}
                                    <span class={styles.dim}>
                                        · {character.className} {character.level}
                                    </span>
                                </button>
                            )}
                        </For>
                    </Show>
                </Loading>
            </Menu>
        </div>
    );
}

function Spell(props: { spell: SpellDetail }) {
    const spell = () => props.spell;
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <>
            <div class={entryStyles.tags}>
                <Show when={spell().school}>
                    {(school) => (
                        <span class={schoolTag(school().name)}>
                            {school().name}
                            {spell().subschools.length > 0
                                ? ` (${spell()
                                      .subschools.map((subschool) => subschool.name)
                                      .join(", ")})`
                                : ""}
                        </span>
                    )}
                </Show>
                <For each={spell().descriptors}>
                    {(descriptor) => <span class={tag({ tone: "muted" })}>{descriptor}</span>}
                </For>
                <Show when={spell().deity}>{(deity) => <span class={tag({ tone: "gold" })}>{deity().name}</span>}</Show>
                <Loading fallback={null}>
                    <Show when={me()}>
                        <AddToSpellbook spell={spell()} />
                    </Show>
                </Loading>
            </div>
            <dl class={entryStyles.facts}>
                <Fact label="Casting time" value={spell().castingTime} />
                <Fact label="Components" value={spell().components.text || "—"} />
                <Fact label="Range" value={spell().range} />
                <Fact label="Area" value={spell().area} />
                <Fact label="Effect" value={spell().effect} />
                <Fact label="Targets" value={spell().targets} />
                <Fact label="Duration" value={spell().duration} />
                <Fact label="Saving throw" value={spell().savingThrow} />
                <Fact label="Spell resistance" value={spell().spellResistance} />
            </dl>
            <hr class={entryStyles.rule} />
            <Levels spell={spell()} />
            <hr class={entryStyles.rule} />
            <Prose sections={spell().prose} />
            <Show when={spell().race}>
                <Section label="Race">
                    <p class={entryStyles.value}>{spell().race}</p>
                </Section>
            </Show>
            <SourceLine sources={spell().sources} fallback={spell().sourcebook} link={spell().link} />
        </>
    );
}

/** The spell `spellId`, in a dialog over `listPath` (closing returns there). */
export function SpellEntry(props: { spellId: string; listPath: string }) {
    const spell = createLiveQuery(rpc, "rules.spells.get", () => ({ id: props.spellId }));
    return (
        <Loading fallback={null}>
            <Title>{spell().name} · numsgil.co</Title>
            <DetailDialog id="spell" listPath={props.listPath} title={spell().name}>
                <Spell spell={spell()} />
            </DetailDialog>
        </Loading>
    );
}
