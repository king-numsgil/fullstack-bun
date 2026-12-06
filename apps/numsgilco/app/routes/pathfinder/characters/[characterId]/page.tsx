import { Title } from "@solidjs/meta";
import { ArrowLeft, ChevronDown, Minus, Moon, Pencil, Plus, Trash2, X } from "@lucide/solid";
import { createMemo, createSignal, For, Loading, Show, type Element as SolidElement } from "solid-js";
import { Menu } from "@numsgil/design";
import { Outlet, type RouteProps } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { alert, button, menu, navLink, panel, tag } from "@/styled-system/recipes";
import type { CharacterDetail } from "@/server/rules/characters.ts";
import { Link, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { AddSpells } from "../../_parts/add-spells.tsx";
import { CharacterForm } from "../../_parts/character-form.tsx";
import { levelLabel, levelsInUse, messageOf, sourceLabel, SPELL_LEVELS } from "../../_parts/characters.ts";
import { openFromList } from "../../_parts/detail.tsx";
import { currentSearch, textParam } from "../../_parts/url-state.ts";

// A character's spellbook, ported from the old app's Spellbook page: today's spells (prepared
// slots to tick off, or spontaneous slots to spend), the spellbook or spells known, and what its
// domains, bloodlines... grant. Every change goes to the server, and the page follows through
// the character's live query.

const styles = {
    page: css({ display: "grid", gap: "5" }),
    back: css({
        display: "inline-flex",
        alignItems: "center",
        gap: "1",
        color: "muted",
        fontSize: "sm",
        textDecoration: "none",
        justifySelf: "start",
    }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "start", justifyContent: "space-between", gap: "3" }),
    title: css({ margin: "0" }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1.5", marginBlockStart: "2" }),
    actions: css({ display: "flex", gap: "2", alignItems: "center" }),
    tabs: css({
        display: "flex",
        gap: "1",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
        overflowX: "auto",
    }),
    // Side by side, every card is as tall as the tallest, so rows line up and gaps stay even;
    // one per row on phones, at their own height.
    levels: css({
        display: "grid",
        gap: "3",
        alignItems: "start",
        md: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gridAutoRows: "[1fr]", alignItems: "stretch" },
    }),
    granted: css({
        display: "grid",
        gap: "3",
        alignItems: "start",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 18rem), 1fr))",
    }),
    cardHead: css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "2" }),
    cardTitle: css({ textStyle: "heading", margin: "0" }),
    badges: css({ display: "flex", alignItems: "center", gap: "1.5", flexWrap: "wrap", justifyContent: "end" }),
    rows: css({ display: "grid", gap: "1", listStyle: "none", padding: "0", margin: "0" }),
    // Tall rows: tapped mid-game, on a phone.
    row: css({ display: "flex", alignItems: "center", gap: "2", minHeight: "[2.75rem]" }),
    spell: css({ flex: "1", minWidth: "0", fontSize: "sm" }),
    struck: css({ textDecoration: "line-through", opacity: "disabled" }),
    from: css({ display: "block", color: "muted", fontSize: "xs" }),
    check: css({ width: "5", height: "5", flexShrink: "0" }),
    split: css({ display: "flex" }),
    empty: css({ color: "muted", fontSize: "sm", margin: "0" }),
    count: css({ textStyle: "mono", fontSize: "xs", fontWeight: "bold" }),
};

type Act = (action: () => Promise<unknown>) => void;
type Tab = "today" | "book" | "granted";

/** A spell's name, opening it in a dialog over the spellbook (the tab kept). */
function SpellLink(props: { characterId: string; spellId: string; name: string; struck?: boolean }) {
    const href = () => `/pathfinder/characters/${props.characterId}/spells/${props.spellId}${currentSearch()}`;
    return (
        <Link
            href={href() as Parameters<typeof navigate>[0]}
            class={props.struck ? `${styles.spell} ${styles.struck}` : styles.spell}
        >
            <span onClick={(event) => openFromList(event, href())}>{props.name}</span>
        </Link>
    );
}

function LevelCard(props: { level: number; badges?: SolidElement; children?: SolidElement }) {
    return (
        <section class={panel({ marker: "none" })} aria-label={levelLabel(props.level)}>
            <div class={styles.cardHead}>
                <h3 class={styles.cardTitle}>{levelLabel(props.level)}</h3>
                <div class={styles.badges}>{props.badges}</div>
            </div>
            <ul class={styles.rows}>{props.children}</ul>
        </section>
    );
}

/** Slots of this level filled today ("2/3 prepared"), red when over. */
function PreparedCount(props: { character: CharacterDetail; level: number }) {
    const prepared = () => props.character.preparedSpells.filter((p) => p.level === props.level).length;
    const slots = () => props.character.slots[props.level] ?? 0;
    return (
        <Show when={props.level > 0 && (slots() > 0 || prepared() > 0)}>
            <span class={prepared() > slots() ? tag({ tone: "rose" }) : tag({ tone: "muted" })}>
                {prepared()}/{slots()} prepared
            </span>
        </Show>
    );
}

/**
 * Prepares a spell at its own level, or (the arrow's menu) in a higher slot the character has.
 * Shows how many times it is prepared today.
 */
function PrepareButton(props: {
    character: CharacterDetail;
    act: Act;
    where: string;
    spellId: string;
    name: string;
    level: number;
}) {
    const count = () => props.character.preparedSpells.filter((p) => p.spellId === props.spellId).length;
    // Cantrips are at will: no point spending a real slot on one.
    const higher = () =>
        props.level === 0 ? [] : SPELL_LEVELS.filter((l) => l > props.level && (props.character.slots[l] ?? 0) > 0);
    const prepare = (level: number) =>
        props.act(() => rpc.api.characters.prepared.add({ id: props.character.id, spellId: props.spellId, level }));
    const m = menu();
    return (
        <>
            <Show when={count() > 0}>
                <span class={tag()} aria-label={`Prepared ${count()} times`}>
                    ×{count()}
                </span>
            </Show>
            <span class={styles.split}>
                <button
                    type="button"
                    class={button({ size: "sm" })}
                    aria-label={`Prepare ${props.name}`}
                    onClick={() => prepare(props.level)}
                >
                    Prepare
                </button>
                <Show when={higher().length > 0}>
                    <Menu
                        id={`prepare-${props.where}-${props.spellId}`}
                        align="end"
                        class={button({ size: "sm" })}
                        label={`Prepare ${props.name} in a higher slot`}
                        trigger={<ChevronDown size={16} aria-hidden="true" />}
                    >
                        <div class={m.heading}>Prepare in a higher slot</div>
                        <For each={higher()}>
                            {(level) => (
                                <button type="button" class={m.item} onClick={() => prepare(level)}>
                                    Level {level} slot
                                </button>
                            )}
                        </For>
                    </Menu>
                </Show>
            </span>
        </>
    );
}

/** A prepared caster's day: tick spells off as they are cast. */
function PreparedToday(props: { character: CharacterDetail; act: Act }) {
    const levels = () => levelsInUse(props.character);
    /** The spells' own levels, to flag those prepared in a higher slot. */
    const ownLevel = createMemo(() => new Map(props.character.spells.map((spell) => [spell.id, spell.level])));
    return (
        <Show
            when={levels().length > 0}
            fallback={
                <p class={styles.empty}>Set your spells per day (Edit) and prepare spells from the Spellbook tab.</p>
            }
        >
            <div class={styles.levels}>
                <For each={levels()}>
                    {(level) => {
                        const prepared = () => props.character.preparedSpells.filter((p) => p.level === level);
                        const left = () => prepared().filter((p) => !p.cast).length;
                        const slots = () => props.character.slots[level] ?? 0;
                        return (
                            <LevelCard
                                level={level}
                                badges={
                                    level === 0 ? (
                                        <span class={tag({ tone: "muted" })}>At will</span>
                                    ) : (
                                        <>
                                            <Show when={prepared().length > 0}>
                                                <span class={left() > 0 ? tag() : tag({ tone: "muted" })}>
                                                    {left()} left
                                                </span>
                                            </Show>
                                            <PreparedCount character={props.character} level={level} />
                                        </>
                                    )
                                }
                            >
                                <Show
                                    when={prepared().length > 0}
                                    fallback={<li class={styles.empty}>Nothing prepared.</li>}
                                >
                                    <For each={prepared()}>
                                        {(slot) => {
                                            const own = () => ownLevel().get(slot.spellId);
                                            return (
                                                <li class={styles.row}>
                                                    <Show when={level > 0}>
                                                        <input
                                                            type="checkbox"
                                                            class={styles.check}
                                                            aria-label={`Cast ${slot.name}`}
                                                            checked={slot.cast}
                                                            onChange={(event) => {
                                                                const cast = event.currentTarget.checked;
                                                                props.act(() =>
                                                                    rpc.api.characters.prepared.cast({
                                                                        id: props.character.id,
                                                                        preparedId: slot.id,
                                                                        cast,
                                                                    }),
                                                                );
                                                            }}
                                                        />
                                                    </Show>
                                                    <SpellLink
                                                        characterId={props.character.id}
                                                        spellId={slot.spellId}
                                                        name={slot.name}
                                                        struck={slot.cast}
                                                    />
                                                    <Show when={(own() ?? level) < level}>
                                                        <span class={tag({ tone: "sky" })}>level {own()}</span>
                                                    </Show>
                                                    <button
                                                        type="button"
                                                        class={button({ tone: "ghost", size: "icon" })}
                                                        aria-label={`Unprepare ${slot.name}`}
                                                        onClick={() =>
                                                            props.act(() =>
                                                                rpc.api.characters.prepared.remove({
                                                                    id: props.character.id,
                                                                    preparedId: slot.id,
                                                                }),
                                                            )
                                                        }
                                                    >
                                                        <X size={18} aria-hidden="true" />
                                                    </button>
                                                </li>
                                            );
                                        }}
                                    </For>
                                </Show>
                            </LevelCard>
                        );
                    }}
                </For>
            </div>
        </Show>
    );
}

/** A spontaneous caster's day: spend slots by level. */
function SpontaneousToday(props: { character: CharacterDetail; act: Act }) {
    const levels = () => levelsInUse(props.character);
    const setUsed = (level: number, used: number) => {
        const slotsUsed = props.character.slotsUsed.map((n, i) => (i === level ? used : n));
        props.act(() => rpc.api.characters.update({ id: props.character.id, slotsUsed }));
    };
    return (
        <Show
            when={levels().length > 0}
            fallback={
                <p class={styles.empty}>
                    Set your spells per day with the pencil, then add spells in the{" "}
                    {props.character.prepared ? "Spellbook" : "Spells known"} tab.
                </p>
            }
        >
            <div class={styles.levels}>
                <For each={levels()}>
                    {(level) => {
                        const known = () => props.character.spells.filter((spell) => spell.level === level);
                        const slots = () => props.character.slots[level] ?? 0;
                        const used = () => Math.min(props.character.slotsUsed[level] ?? 0, slots());
                        const left = () => slots() - used();
                        return (
                            <LevelCard
                                level={level}
                                badges={
                                    level === 0 ? (
                                        <span class={tag({ tone: "muted" })}>At will</span>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                class={button({ size: "icon" })}
                                                aria-label={`Restore a level ${level} slot`}
                                                disabled={used() === 0}
                                                onClick={() => setUsed(level, used() - 1)}
                                            >
                                                <Plus size={18} aria-hidden="true" />
                                            </button>
                                            <span
                                                class={left() > 0 ? tag() : tag({ tone: "muted" })}
                                                id={`slots-left-${level}`}
                                            >
                                                {left()}/{slots()} left
                                            </span>
                                            <button
                                                type="button"
                                                class={button({ size: "icon" })}
                                                aria-label={`Spend a level ${level} slot`}
                                                disabled={left() === 0}
                                                onClick={() => setUsed(level, used() + 1)}
                                            >
                                                <Minus size={18} aria-hidden="true" />
                                            </button>
                                        </>
                                    )
                                }
                            >
                                <Show
                                    when={known().length > 0}
                                    fallback={<li class={styles.empty}>No spells known.</li>}
                                >
                                    <For each={known()}>
                                        {(spell) => (
                                            <li class={styles.row}>
                                                <SpellLink
                                                    characterId={props.character.id}
                                                    spellId={spell.id}
                                                    name={spell.name}
                                                />
                                                <Show when={level > 0}>
                                                    <button
                                                        type="button"
                                                        class={button({ size: "sm" })}
                                                        aria-label={`Cast ${spell.name}`}
                                                        disabled={left() === 0}
                                                        onClick={() => setUsed(level, used() + 1)}
                                                    >
                                                        Cast
                                                    </button>
                                                </Show>
                                            </li>
                                        )}
                                    </For>
                                </Show>
                            </LevelCard>
                        );
                    }}
                </For>
            </div>
        </Show>
    );
}

/** The spellbook or spells known, to prepare from and remove from. */
function KnownSpells(props: { character: CharacterDetail; act: Act }) {
    const [adding, setAdding] = createSignal(false);
    const levels = () =>
        levelsInUse(props.character).filter((level) => props.character.spells.some((spell) => spell.level === level));
    return (
        <>
            <div>
                <button id="add-spells-button" type="button" class={button()} onClick={() => setAdding(true)}>
                    <Plus size={16} aria-hidden="true" /> Add spells
                </button>
            </div>
            <Show
                when={levels().length > 0}
                fallback={<p class={styles.empty}>No spells yet: Add spells puts them here.</p>}
            >
                <div class={styles.levels}>
                    <For each={levels()}>
                        {(level) => {
                            const known = () => props.character.spells.filter((spell) => spell.level === level);
                            return (
                                <LevelCard
                                    level={level}
                                    badges={
                                        <>
                                            <Show when={props.character.prepared}>
                                                <PreparedCount character={props.character} level={level} />
                                            </Show>
                                            <span class={tag({ tone: "muted" })}>{known().length} known</span>
                                        </>
                                    }
                                >
                                    <For each={known()}>
                                        {(spell) => (
                                            <li class={styles.row}>
                                                <SpellLink
                                                    characterId={props.character.id}
                                                    spellId={spell.id}
                                                    name={spell.name}
                                                />
                                                <Show when={props.character.prepared}>
                                                    <PrepareButton
                                                        character={props.character}
                                                        act={props.act}
                                                        where="book"
                                                        spellId={spell.id}
                                                        name={spell.name}
                                                        level={level}
                                                    />
                                                </Show>
                                                <button
                                                    type="button"
                                                    class={button({ tone: "ghost", size: "icon" })}
                                                    aria-label={`Remove ${spell.name}`}
                                                    onClick={() =>
                                                        props.act(() =>
                                                            rpc.api.characters.spells.remove({
                                                                id: props.character.id,
                                                                spellId: spell.id,
                                                            }),
                                                        )
                                                    }
                                                >
                                                    <Trash2 size={16} aria-hidden="true" />
                                                </button>
                                            </li>
                                        )}
                                    </For>
                                </LevelCard>
                            );
                        }}
                    </For>
                </div>
            </Show>
            <Show when={adding()}>
                <AddSpells
                    character={props.character}
                    onClose={() => setAdding(false)}
                    onAdd={async (spellId, level) => {
                        props.act(() => rpc.api.characters.spells.set({ id: props.character.id, spellId, level }));
                    }}
                />
            </Show>
        </>
    );
}

/** What the character's domains, bloodlines... grant at its level, computed by the server. */
function Granted(props: { character: CharacterDetail; act: Act }) {
    const granted = createLiveQuery(rpc, "characters.granted", () => ({ id: props.character.id }));
    const known = createMemo(() => new Set(props.character.spells.map((spell) => spell.id)));
    const levels = createMemo(() => [...new Set(granted().map((spell) => spell.level))]);
    return (
        <Show when={granted().length > 0} fallback={<p class={styles.empty}>No spells granted at this level yet.</p>}>
            <div class={styles.granted}>
                <For each={levels()}>
                    {(level) => (
                        <LevelCard
                            level={level}
                            badges={
                                <Show when={props.character.prepared}>
                                    <PreparedCount character={props.character} level={level} />
                                </Show>
                            }
                        >
                            <For each={granted().filter((spell) => spell.level === level)}>
                                {(spell) => (
                                    <li class={styles.row}>
                                        <span class={styles.spell}>
                                            <SpellLink
                                                characterId={props.character.id}
                                                spellId={spell.spellId}
                                                name={
                                                    spell.notes.length > 0
                                                        ? `${spell.name} (${spell.notes.join("; ")})`
                                                        : spell.name
                                                }
                                            />
                                            <span class={styles.from}>{spell.sources.join(", ")}</span>
                                        </span>
                                        <Show when={props.character.prepared}>
                                            <PrepareButton
                                                character={props.character}
                                                act={props.act}
                                                where="granted"
                                                spellId={spell.spellId}
                                                name={spell.name}
                                                level={level}
                                            />
                                        </Show>
                                        <Show
                                            when={!known().has(spell.spellId)}
                                            fallback={<span class={tag({ tone: "muted" })}>Known</span>}
                                        >
                                            <button
                                                type="button"
                                                class={button({ tone: "ghost", size: "sm" })}
                                                aria-label={`Add ${spell.name}`}
                                                onClick={() =>
                                                    props.act(() =>
                                                        rpc.api.characters.spells.set({
                                                            id: props.character.id,
                                                            spellId: spell.spellId,
                                                            level,
                                                        }),
                                                    )
                                                }
                                            >
                                                Add
                                            </button>
                                        </Show>
                                    </li>
                                )}
                            </For>
                        </LevelCard>
                    )}
                </For>
            </div>
        </Show>
    );
}

function Spellbook(props: { character: CharacterDetail }) {
    const character = () => props.character;
    const [error, setError] = createSignal<string | null>(null);
    const [editing, setEditing] = createSignal(false);
    const act: Act = (action) => {
        setError(null);
        action().catch((caught: unknown) => setError(messageOf(caught)));
    };
    const hasSources = () => character().sources.length > 0;
    const tab = (): Tab => {
        const asked = textParam("tab");
        return asked === "book" || (asked === "granted" && hasSources()) ? asked : "today";
    };
    const tabHref = (to: Tab) =>
        `/pathfinder/characters/${character().id}${to === "today" ? "" : `?tab=${to}`}` as Parameters<
            typeof navigate
        >[0];
    const m = menu();

    return (
        <section class={styles.page}>
            <Link href="/pathfinder/characters" class={styles.back}>
                <ArrowLeft size={14} aria-hidden="true" /> Spellbooks
            </Link>
            <div class={styles.head}>
                <div>
                    <h2 id="character-name-title" class={styles.title}>
                        {character().name}
                    </h2>
                    <div class={styles.tags}>
                        <span class={tag()}>
                            {character().className} {character().level}
                        </span>
                        <span class={tag({ tone: "muted" })}>{character().prepared ? "Prepared" : "Spontaneous"}</span>
                        <For each={character().sources}>
                            {(src) => (
                                <span class={tag({ tone: "rose" })}>
                                    {sourceLabel(src.name, src.type, src.domainName)}
                                </span>
                            )}
                        </For>
                    </div>
                </div>
                <div class={styles.actions}>
                    <Menu
                        id="rest"
                        align="end"
                        class={button()}
                        trigger={
                            <>
                                <Moon size={16} aria-hidden="true" /> Rest
                            </>
                        }
                    >
                        <div class={m.heading}>Start a new day?</div>
                        <button
                            type="button"
                            class={m.item}
                            onClick={() => act(() => rpc.api.characters.rest({ id: character().id }))}
                        >
                            Restore all spell slots
                        </button>
                    </Menu>
                    <button
                        id="edit-character"
                        type="button"
                        class={button({ size: "icon" })}
                        aria-label="Edit character"
                        onClick={() => setEditing(true)}
                    >
                        <Pencil size={18} aria-hidden="true" />
                    </button>
                </div>
            </div>

            <Show when={error()}>
                {(message) => {
                    const a = alert({ tone: "danger" });
                    return (
                        <div class={a.root} role="alert">
                            <span>{message()}</span>
                            <button
                                type="button"
                                class={button({ tone: "ghost", size: "sm" })}
                                onClick={() => setError(null)}
                            >
                                Dismiss
                            </button>
                        </div>
                    );
                }}
            </Show>

            <nav class={styles.tabs} aria-label="Spellbook">
                <Link href={tabHref("today")} class={navLink()} current={tab() === "today"}>
                    Today
                </Link>
                <Link href={tabHref("book")} class={navLink()} current={tab() === "book"}>
                    {character().prepared ? "Spellbook" : "Spells known"}
                </Link>
                <Show when={hasSources()}>
                    <Link href={tabHref("granted")} class={navLink()} current={tab() === "granted"}>
                        Granted
                    </Link>
                </Show>
            </nav>

            <Show when={tab() === "today"}>
                <Show when={character().prepared} fallback={<SpontaneousToday character={character()} act={act} />}>
                    <PreparedToday character={character()} act={act} />
                </Show>
            </Show>
            <Show when={tab() === "book"}>
                <KnownSpells character={character()} act={act} />
            </Show>
            <Show when={tab() === "granted"}>
                <Loading fallback={<p class={styles.empty}>Loading…</p>}>
                    <Granted character={character()} act={act} />
                </Loading>
            </Show>

            <Show when={editing()}>
                <CharacterForm
                    character={character()}
                    onClose={() => setEditing(false)}
                    onSaved={() => setEditing(false)}
                    onDeleted={() => navigate("/pathfinder/characters", { replace: true })}
                />
            </Show>
        </section>
    );
}

/** /pathfinder/characters/:characterId: a character's spellbook; a spell opens over it. */
export default function SpellbookPage(props: RouteProps<"/pathfinder/characters/:characterId">) {
    const character = createLiveQuery(rpc, "characters.get", () => ({ id: props.params.characterId }));
    return (
        <>
            <Title>{character().name} · numsgil.co</Title>
            <Spellbook character={character()} />
            <Outlet />
        </>
    );
}
