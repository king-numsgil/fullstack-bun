import { Title } from "@solidjs/meta";
import { createSignal, For, Show } from "solid-js";
import type { NoteRef } from "@/server/notes.ts";
import type { RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { bareButton, button, panel, tag } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";
import { NoteBody } from "../../_parts/note-body.tsx";
import type { load } from "./route.ts";

const styles = {
    article: css({ display: "grid", gap: "4" }),
    crumbs: css({
        display: "flex",
        flexWrap: "wrap",
        gap: "1.5",
        margin: "0",
        fontSize: "sm",
        color: "muted",
        "& a": { color: "muted" },
        "& li + li::before": { content: '"/"', marginInlineEnd: "1.5" },
    }),
    more: css({ paddingInline: "1" }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "3" }),
    title: css({ margin: "0", fontSize: "4xl" }),
    actions: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    meta: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1.5" }),
    properties: css({
        display: "grid",
        gridTemplateColumns: "max-content minmax(0, 1fr)",
        columnGap: "4",
        rowGap: "1",
        margin: "0",
        "& dt": { textStyle: "label", color: "muted", paddingBlockStart: "0.5" },
        "& dd": { margin: "0", overflowWrap: "anywhere" },
    }),
    related: css({
        display: "grid",
        gap: "4",
        gridTemplateColumns: "minmax(0, 1fr)",
        sm: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
        "& ul": { display: "grid", gap: "1" },
        "& a": { textDecoration: "none" },
    }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0" }),
};

const VISIBILITY_LABEL = { private: "Private", members: "All members", shared: "Shared" } as const;

/** /spaces/:spaceId/notes/:noteId: a note, inside its space's page. */
export default function NotePage(props: RouteProps<"/spaces/:spaceId/notes/:noteId", ReturnType<typeof load>>) {
    const note = () => props.data();
    const base = () => `/spaces/${note().spaceId}` as const;
    // A deep note's parents: the first, "…", and the last two, until "…" is clicked.
    const [allCrumbs, setAllCrumbs] = createSignal(false);
    const crumbs = (): (NoteRef | "more")[] => {
        const list = note().ancestors;
        return allCrumbs() || list.length <= 4 ? list : [list[0] as NoteRef, "more", ...list.slice(-2)];
    };

    return (
        <article id="note" class={`${panel({ marker: "none" })} ${styles.article}`}>
            <Title>{note().title} · numsgil.co</Title>
            <Show when={note().ancestors.length > 0}>
                <ol id="note-ancestors" class={styles.crumbs} aria-label="Parents">
                    <For each={crumbs()}>
                        {(crumb) =>
                            crumb === "more" ? (
                                <li>
                                    <button
                                        id="note-ancestors-more"
                                        type="button"
                                        class={`${bareButton()} ${styles.more}`}
                                        title={`Show all ${note().ancestors.length} parents`}
                                        onClick={() => setAllCrumbs(true)}
                                    >
                                        …
                                    </button>
                                </li>
                            ) : (
                                <li>
                                    <Link href={`${base()}/notes/${crumb.id}`}>{crumb.title}</Link>
                                </li>
                            )
                        }
                    </For>
                </ol>
            </Show>
            <header class={styles.head}>
                <h2 id="note-title" class={styles.title}>
                    {note().title}
                </h2>
                <Show when={note().canEdit}>
                    <div class={styles.actions}>
                        <Link href={`${base()}/edit/${note().id}`} class={button({ size: "sm" })}>
                            Edit
                        </Link>
                        <Link href={`${base()}/new?parent=${note().id}`} class={button({ tone: "ghost", size: "sm" })}>
                            New note under it
                        </Link>
                    </div>
                </Show>
            </header>
            <div class={styles.meta}>
                <For each={note().tags}>{(name) => <span class={tag({ tone: "sky" })}>{name}</span>}</For>
                <Show when={note().canEdit}>
                    <span
                        id="note-visibility"
                        class={tag({ tone: note().visibility === "private" ? "muted" : "gold" })}
                    >
                        {VISIBILITY_LABEL[note().visibility]}
                        <Show when={note().visibility === "shared" && note().sharedWith}>
                            {(people) => (
                                <>
                                    {" "}
                                    with{" "}
                                    {people()
                                        .map((p) => p.username)
                                        .join(", ") || "nobody"}
                                </>
                            )}
                        </Show>
                    </span>
                </Show>
            </div>
            <Show when={note().properties.length > 0}>
                <dl id="note-properties" class={styles.properties}>
                    <For each={note().properties}>
                        {(property) => (
                            <>
                                <dt>{property.key}</dt>
                                <dd>{property.value}</dd>
                            </>
                        )}
                    </For>
                </dl>
            </Show>
            <Show when={note().html.trim() !== ""} fallback={<p class={styles.hint}>This note has no text yet.</p>}>
                <NoteBody id="note-body" html={note().html} />
            </Show>
            <Show when={note().children.length > 0 || note().backlinks.length > 0}>
                <footer class={styles.related}>
                    <Show when={note().children.length > 0}>
                        <section id="note-children">
                            <h3>Inside</h3>
                            <ul>
                                <For each={note().children}>
                                    {(child) => (
                                        <li>
                                            <Link href={`${base()}/notes/${child.id}`}>{child.title}</Link>
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </section>
                    </Show>
                    <Show when={note().backlinks.length > 0}>
                        <section id="note-backlinks">
                            <h3>Mentioned in</h3>
                            <ul>
                                <For each={note().backlinks}>
                                    {(source) => (
                                        <li>
                                            <Link href={`${base()}/notes/${source.id}`}>{source.title}</Link>
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </section>
                    </Show>
                </footer>
            </Show>
        </article>
    );
}
