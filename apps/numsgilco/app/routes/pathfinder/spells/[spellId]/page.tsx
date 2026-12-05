import { Title } from "@solidjs/meta";
import { createMemo, For, Loading, Show } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { tag } from "@/styled-system/recipes";
import type { SpellDetail } from "@/server/rules/spells.ts";
import { rpc } from "@/app/rpc.ts";
import { DetailDialog } from "../../_parts/detail.tsx";
import { entryStyles, Fact, Prose, Section, SourceLine } from "../../_parts/entry.tsx";
import { schoolTag } from "../../_parts/tones.ts";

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

function Spell(props: { spell: SpellDetail }) {
    const spell = () => props.spell;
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

/** /pathfinder/spells/:spellId: a spell, in a dialog over the list. */
export default function SpellPage(props: RouteProps<"/pathfinder/spells/:spellId">) {
    const spell = createLiveQuery(rpc, "rules.spells.get", () => ({ id: props.params.spellId }));
    return (
        <Loading fallback={null}>
            <Title>{spell().name} · numsgil.co</Title>
            <DetailDialog id="spell" listPath="/pathfinder/spells" title={spell().name}>
                <Spell spell={spell()} />
            </DetailDialog>
        </Loading>
    );
}
