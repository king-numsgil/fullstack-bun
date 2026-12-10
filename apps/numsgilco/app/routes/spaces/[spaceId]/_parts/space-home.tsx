import { createMemo, For, Show } from "solid-js";
import { css } from "@/styled-system/css";
import { button, navLink, panel, tag } from "@/styled-system/recipes";
import type { NoteSummary } from "@/server/notes.ts";
import type { SpaceDetail } from "@/server/spaces.ts";
import { formatDate } from "@/app/format.ts";
import { Link } from "@/app/router.ts";
import { DeleteSpace } from "./delete-space.tsx";
import { RenameSpace } from "./rename-space.tsx";
import { SpaceDescription } from "./space-description.tsx";

/** Past this many, the top of the space is left to the sidebar's tree. */
const TOP_CARDS = 48;

const styles = {
    home: css({ display: "grid", gap: "6" }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: "4", rowGap: "2" }),
    title: css({ display: "flex", alignItems: "center", gap: "1", minWidth: "0" }),
    name: css({ margin: "0", fontSize: "3xl", overflowWrap: "anywhere" }),
    links: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2" }),
    newNote: css({ marginInlineStart: "auto" }),
    // The same columns as a note's page: the space's own content, and a rail.
    columns: css({
        display: "grid",
        gap: "8",
        gridTemplateColumns: "minmax(0, 1fr)",
        alignItems: "start",
        lg: { gridTemplateColumns: "minmax(0, 1fr) var(--sizes-rail)", columnGap: "12" },
    }),
    main: css({ display: "grid", gap: "8", minWidth: "0" }),
    section: css({ display: "grid", gap: "3", "& h3": { margin: "0" } }),
    grid: css({
        display: "grid",
        gap: "3",
        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, var(--sizes-card)), 1fr))",
    }),
    // The whole card is the link; its frame lights up like a button's.
    card: css({
        height: "full",
        gap: "2",
        alignContent: "space-between",
        color: "fg",
        textDecoration: "none",
        transitionProperty: "border-color, background",
        transitionDuration: "normal",
        transitionTimingFunction: "out",
        _hover: { color: "fg", borderColor: "accent", background: "raised" },
    }),
    cardTitle: css({ textStyle: "title", fontSize: "lg", overflowWrap: "anywhere" }),
    meta: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1.5", fontSize: "sm", color: "muted" }),
    rail: css({
        padding: "4",
        lg: { position: "sticky", top: "[calc(var(--spacing-bar) + var(--spacing-6))]" },
        "& h3": { margin: "0", color: "muted" },
    }),
    recent: css({ display: "grid", gap: "1.5", "& a": { textDecoration: "none" } }),
    date: css({ display: "block", fontSize: "sm", color: "muted" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

/** A note as a card: its title, tags, how many notes it holds, when it last changed. */
function NoteCard(props: { spaceId: string; note: NoteSummary; inside: number }) {
    return (
        <Link
            href={`/spaces/${props.spaceId}/notes/${props.note.id}`}
            class={`${panel({ marker: "none" })} ${styles.card}`}
        >
            <span class={styles.cardTitle}>{props.note.title}</span>
            <span class={styles.meta}>
                <For each={props.note.tags.slice(0, 3)}>
                    {(name) => <span class={tag({ tone: "sky" })}>{name}</span>}
                </For>
                <Show when={props.inside > 0}>
                    <span>{props.inside === 1 ? "1 child" : `${props.inside} children`}</span>
                    <span aria-hidden="true">·</span>
                </Show>
                <span>{formatDate(props.note.updatedAt)}</span>
            </span>
        </Link>
    );
}

/**
 * The space's front page: its name and settings, the description, the pinned notes and the
 * notes at the top of the space as cards, and what changed lately in a rail.
 */
export function SpaceHome(props: { spaceId: string; space: SpaceDetail; tree: NoteSummary[] }) {
    const editor = () => props.space.role !== "reader";

    // How many notes each note holds, and the notes at the top: those without a parent, or
    // whose parent the caller cannot see (as in the sidebar's tree). Pinned notes have their
    // own cards above, so they are not repeated here.
    const shape = createMemo(() => {
        const ids = new Set(props.tree.map((note) => note.id));
        const inside = new Map<string, number>();
        const top: NoteSummary[] = [];
        for (const note of props.tree) {
            if (note.parentId !== null && ids.has(note.parentId)) {
                inside.set(note.parentId, (inside.get(note.parentId) ?? 0) + 1);
            } else if (note.pinnedAt === null) {
                top.push(note);
            }
        }
        return { inside, top };
    });
    const pinned = () =>
        props.tree
            .filter((note) => note.pinnedAt !== null)
            .sort((a, b) => (a.pinnedAt?.getTime() ?? 0) - (b.pinnedAt?.getTime() ?? 0));
    const recent = () => [...props.tree].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, 10);
    const card = (note: NoteSummary) => (
        <li>
            <NoteCard spaceId={props.spaceId} note={note} inside={shape().inside.get(note.id) ?? 0} />
        </li>
    );

    return (
        <div id="space-home" class={styles.home}>
            <header class={styles.head}>
                <div class={styles.title}>
                    <h2 id="space-name" class={styles.name}>
                        {props.space.name}
                    </h2>
                    {/* Outside the heading: its dialog is not part of the title. */}
                    <Show when={props.space.role === "owner"}>
                        <RenameSpace spaceId={props.spaceId} name={props.space.name} />
                    </Show>
                </div>
                <div class={styles.links}>
                    <span id="space-role" class={props.space.role === "reader" ? tag({ tone: "muted" }) : tag()}>
                        {props.space.role}
                    </span>
                    <Show when={editor()}>
                        <Link href={`/spaces/${props.spaceId}/members`} class={navLink()}>
                            Members
                        </Link>
                        <Link href={`/spaces/${props.spaceId}/trash`} class={navLink()}>
                            Trash
                        </Link>
                    </Show>
                </div>
                <Show when={editor()}>
                    <Link
                        href={`/spaces/${props.spaceId}/edit/new`}
                        class={`${button({ tone: "primary", size: "sm" })} ${styles.newNote}`}
                    >
                        New note
                    </Link>
                </Show>
            </header>
            <div class={styles.columns}>
                <div class={styles.main}>
                    <SpaceDescription
                        spaceId={props.spaceId}
                        html={props.space.html}
                        markdown={props.space.description}
                    />
                    <Show when={pinned().length > 0 || (editor() && props.tree.length > 0)}>
                        <section id="space-pinned" class={styles.section}>
                            <h3>Pinned</h3>
                            <Show
                                when={pinned().length > 0}
                                fallback={<p class={styles.hint}>Pin a note from its page to keep it here.</p>}
                            >
                                <ul class={styles.grid}>
                                    <For each={pinned()}>{card}</For>
                                </ul>
                            </Show>
                        </section>
                    </Show>
                    {/* Hidden when every note at the top is pinned; an empty space still says so. */}
                    <Show when={shape().top.length > 0 || props.tree.length === 0}>
                        <section id="space-top" class={styles.section}>
                            <h3>Notes</h3>
                            <Show
                                when={shape().top.length > 0}
                                fallback={
                                    <p id="space-empty" class={styles.hint}>
                                        No notes here yet.
                                        <Show when={editor()}>
                                            {" "}
                                            <Link href={`/spaces/${props.spaceId}/edit/new`}>Write the first one.</Link>
                                        </Show>
                                    </p>
                                }
                            >
                                <ul class={styles.grid}>
                                    <For each={shape().top.slice(0, TOP_CARDS)}>{card}</For>
                                </ul>
                                <Show when={shape().top.length > TOP_CARDS}>
                                    <p class={styles.hint}>
                                        And {shape().top.length - TOP_CARDS} more: filter them in the sidebar.
                                    </p>
                                </Show>
                            </Show>
                        </section>
                    </Show>
                    {/* Last, out of the way: the owner's only. */}
                    <Show when={props.space.role === "owner"}>
                        <DeleteSpace spaceId={props.spaceId} name={props.space.name} />
                    </Show>
                </div>
                <Show when={recent().length > 0}>
                    <aside class={`${panel()} ${styles.rail}`}>
                        <section id="space-recent" class={styles.section}>
                            <h3>Recently changed</h3>
                            <ul class={styles.recent}>
                                <For each={recent()}>
                                    {(note) => (
                                        <li>
                                            <Link href={`/spaces/${props.spaceId}/notes/${note.id}`}>{note.title}</Link>
                                            <span class={styles.date}>{formatDate(note.updatedAt)}</span>
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </section>
                    </aside>
                </Show>
            </div>
        </div>
    );
}
