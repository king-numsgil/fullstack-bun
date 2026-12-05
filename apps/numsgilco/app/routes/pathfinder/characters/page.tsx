import { Title } from "@solidjs/meta";
import { Plus } from "@lucide/solid";
import { createSignal, For, Loading, Show } from "solid-js";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, panel, tag } from "@/styled-system/recipes";
import { Link, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { CharacterForm } from "../_parts/character-form.tsx";

const styles = {
    page: css({ display: "grid", gap: "5" }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "end", justifyContent: "space-between", gap: "3" }),
    title: css({ margin: "0" }),
    count: css({ color: "muted", fontSize: "sm", margin: "0" }),
    grid: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 16rem), 1fr))",
        listStyle: "none",
        padding: "0",
        margin: "0",
    }),
    card: css({
        textDecoration: "none",
        color: "fg",
        transitionProperty: "border-color",
        transitionDuration: "fast",
        _hover: { borderColor: "accent", color: "fg" },
    }),
    name: css({ textStyle: "title", fontSize: "xl" }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1.5" }),
};

/** The caller's characters, as cards. */
function CharacterList() {
    const list = createLiveQuery(rpc, "characters.list");
    return (
        <>
            <p class={styles.count}>
                {list().length === 0
                    ? "No characters yet."
                    : `${list().length} character${list().length === 1 ? "" : "s"}`}
            </p>
            <Show when={list().length > 0}>
                <ul id="characters" class={styles.grid}>
                    <For each={list()}>
                        {(character) => (
                            <li>
                                <Link
                                    href={`/pathfinder/characters/${character.id}`}
                                    class={`${panel()} ${styles.card}`}
                                >
                                    <span class={styles.name}>{character.name}</span>
                                    <span class={styles.tags}>
                                        <span class={tag()}>
                                            {character.className} {character.level}
                                        </span>
                                        <span class={tag({ tone: "muted" })}>
                                            {character.prepared ? "Prepared" : "Spontaneous"}
                                        </span>
                                    </span>
                                </Link>
                            </li>
                        )}
                    </For>
                </ul>
            </Show>
        </>
    );
}

/** /pathfinder/characters: the caller's characters, and a new one. */
export default function CharactersPage() {
    const [creating, setCreating] = createSignal(false);
    return (
        <section class={styles.page}>
            <Title>Spellbooks · numsgil.co</Title>
            <div class={styles.head}>
                <h2 class={styles.title}>Spellbooks</h2>
                <button
                    id="new-character"
                    type="button"
                    class={button({ tone: "primary" })}
                    onClick={() => setCreating(true)}
                >
                    <Plus size={16} aria-hidden="true" /> New character
                </button>
            </div>
            <Loading fallback={<p class={styles.count}>Loading…</p>}>
                <CharacterList />
            </Loading>
            <Show when={creating()}>
                <CharacterForm
                    onClose={() => setCreating(false)}
                    onSaved={(id) => navigate(`/pathfinder/characters/${id}`)}
                />
            </Show>
        </section>
    );
}
