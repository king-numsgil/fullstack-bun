import { Plus } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { For, Loading, Show } from "solid-js";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { button, panel, tag } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { openNewSpace } from "./_parts/new-space.tsx";

const styles = {
    home: css({ display: "grid", gap: "10" }),
    page: css({ display: "grid", gap: "6" }),
    blurb: css({ color: "muted", fontSize: "sm" }),
    heading: css({ margin: "0" }),
    intro: css({ textStyle: "prose", margin: "0" }),
    // As many columns as fit: a few spaces fill a row instead of a corner.
    grid: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, var(--sizes-rail)), 1fr))",
    }),
    // The whole card is the link; its frame lights up like a button's.
    card: css({
        minHeight: "24",
        alignContent: "space-between",
        color: "fg",
        textDecoration: "none",
        transitionProperty: "border-color, background",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        _hover: { color: "fg", borderColor: "accent", background: "raised" },
    }),
    name: css({ textStyle: "title", fontSize: "xl", overflowWrap: "anywhere" }),
    headRow: css({
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
    }),
};

/** The caller's spaces as cards, and the button to create one. */
function Spaces() {
    const list = createLiveQuery(rpc, "spaces.list");
    return (
        <section class={styles.page}>
            <div class={styles.headRow}>
                <h2 class={styles.heading}>Your spaces</h2>
                <button id="space-open-create" type="button" class={button()} onClick={openNewSpace}>
                    <Plus size={16} aria-hidden="true" /> Create a space
                </button>
            </div>
            <Show when={list().length === 0}>
                <p id="no-spaces" class={styles.intro}>
                    No spaces yet: create one to start writing.
                </p>
            </Show>
            <ul id="spaces" class={styles.grid}>
                <For each={list()}>
                    {(space) => (
                        <li>
                            <Link href={`/spaces/${space.id}`} class={`${panel({ marker: "none" })} ${styles.card}`}>
                                <span class={styles.name}>{space.name}</span>
                                <span>
                                    <span class={tag({ tone: space.role === "owner" ? "accent" : "muted" })}>
                                        {space.role}
                                    </span>
                                </span>
                            </Link>
                        </li>
                    )}
                </For>
            </ul>
        </section>
    );
}

/** Pathfinder's three places, for everyone; visitors are asked to log in for the spellbooks. */
function Pathfinder(props: { member: boolean }) {
    const card = `${panel({ marker: "none" })} ${styles.card}`;
    return (
        <section id="home-pathfinder" class={styles.page}>
            <h2 class={styles.heading}>Pathfinder</h2>
            <ul class={styles.grid}>
                <li>
                    <Link href="/pathfinder/spells" class={card}>
                        <span class={styles.name}>Spells</span>
                        <span class={styles.blurb}>Every spell, by class, school and level.</span>
                    </Link>
                </li>
                <li>
                    <Link href="/pathfinder/feats" class={card}>
                        <span class={styles.name}>Feats</span>
                        <span class={styles.blurb}>Every feat, by type and prerequisites.</span>
                    </Link>
                </li>
                <li>
                    <Show
                        when={props.member}
                        fallback={
                            <Link href="/login" class={card}>
                                <span class={styles.name}>Spellbooks</span>
                                <span class={styles.blurb}>Log in to open your characters' spellbooks.</span>
                            </Link>
                        }
                    >
                        <Link href="/pathfinder/characters" class={card}>
                            <span class={styles.name}>Spellbooks</span>
                            <span class={styles.blurb}>Your characters' spells, prepared and cast.</span>
                        </Link>
                    </Show>
                </li>
            </ul>
        </section>
    );
}

/** /: Pathfinder for everyone, then your spaces once logged in. */
export default function HomePage() {
    const me = createLiveQuery(rpc, "auth.me");
    return (
        <>
            <Title>numsgil.co</Title>
            <Loading fallback={<p>Loading…</p>}>
                <div class={styles.home}>
                    <Pathfinder member={!!me()} />
                    <Show when={me()}>
                        <Spaces />
                    </Show>
                </div>
            </Loading>
        </>
    );
}
