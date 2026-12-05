import { Title } from "@solidjs/meta";
import { For, Loading, Show } from "solid-js";
import { Outlet } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    page: css({ display: "grid", gap: "6", maxWidth: "prose" }),
    hint: css({ color: "muted", margin: "0" }),
};

/** The caller's characters, by name. */
function Characters() {
    const list = createLiveQuery(rpc, "characters.list");
    return (
        <Show when={list().length > 0} fallback={<p class={styles.hint}>No characters yet.</p>}>
            <ul id="characters">
                <For each={list()}>
                    {(character) => (
                        <li>
                            <Link href={`/pathfinder/characters/${character.id}`}>{character.name}</Link> (
                            {character.className} {character.level})
                        </li>
                    )}
                </For>
            </ul>
        </Show>
    );
}

/**
 * /pathfinder/characters: the caller's characters, with one's spellbook open under it. A
 * stand-in until the spellbook pages are ported from the old app.
 */
export default function CharactersPage() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <section class={styles.page}>
            <Title>Spellbooks · numsgil.co</Title>
            <h2>Spellbooks</h2>
            <Loading fallback={<p>Loading…</p>}>
                <Show
                    when={me()}
                    fallback={
                        <p class={styles.hint}>
                            <Link href="/login">Log in</Link> to keep your characters' spellbooks.
                        </p>
                    }
                >
                    <p class={styles.hint}>Creating and editing spellbooks comes next.</p>
                    <Characters />
                    <Outlet />
                </Show>
            </Loading>
        </section>
    );
}
