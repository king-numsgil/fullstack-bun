import { Loading, Show } from "solid-js";
import { Outlet } from "@numsgil/framework/router";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

const styles = {
    gate: css({ display: "grid", gap: "3", maxWidth: "prose" }),
    title: css({ margin: "0" }),
    hint: css({ color: "muted", margin: "0" }),
};

/**
 * /pathfinder/characters/...: spellbooks are each person's own, so a visitor is asked to log in.
 * The list and a character's spellbook replace each other under it.
 */
export default function CharactersLayout() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <Loading fallback={<p>Loading…</p>}>
            <Show
                when={me()}
                fallback={
                    <section class={styles.gate}>
                        <h2 class={styles.title}>Spellbooks</h2>
                        <p class={styles.hint}>
                            <Link href="/login">Log in</Link> to keep your characters' spellbooks: spells known, what's
                            prepared today, and the slots left.
                        </p>
                    </section>
                }
            >
                <Outlet />
            </Show>
        </Loading>
    );
}
