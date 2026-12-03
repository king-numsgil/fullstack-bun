import { Title } from "@solidjs/meta";
import { createSignal, For, Show } from "solid-js";
import type { RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { alert, button, panel, tag } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { Link } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { NoteBody } from "../../_parts/note-body.tsx";
import type { load } from "./route.ts";

const styles = {
    article: css({ display: "grid", gap: "6" }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "3" }),
    title: css({ margin: "0", fontSize: "4xl", overflowWrap: "anywhere" }),
    actions: css({ display: "flex", flexWrap: "wrap", gap: "2" }),
    // The text keeps its reading width on the left; the rail sits at the right edge, and
    // what is left of a wide screen goes between them. Below lg the rail follows the text.
    columns: css({
        display: "grid",
        gap: "8",
        gridTemplateColumns: "minmax(0, 1fr)",
        alignItems: "start",
        lg: { gridTemplateColumns: "minmax(0, 1fr) var(--sizes-rail)", columnGap: "12" },
    }),
    rail: css({
        gap: "0",
        padding: "0",
        lg: { position: "sticky", top: "[calc(var(--spacing-bar) + var(--spacing-6))]" },
        "& > section": { display: "grid", gap: "2", padding: "4" },
        "& > :is(section, img) + section": { borderTopWidth: "thin", borderTopStyle: "solid", borderTopColor: "line" },
        "& h3": { margin: "0", color: "muted" },
        "& ul": { display: "grid", gap: "1" },
        "& a": { textDecoration: "none" },
    }),
    // The rail's whole width, edge to edge; a tall image stops at a square-ish height.
    portrait: css({ display: "block", width: "full", maxHeight: "rail", objectFit: "cover" }),
    properties: css({
        display: "grid",
        gridTemplateColumns: "max-content minmax(0, 1fr)",
        columnGap: "4",
        rowGap: "1.5",
        margin: "0",
        "& dt": { textStyle: "label", color: "muted", paddingBlockStart: "0.5" },
        "& dd": { margin: "0", overflowWrap: "anywhere" },
    }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1.5" }),
    hint: css({ color: "muted", margin: "0" }),
};

const VISIBILITY_LABEL = { private: "Private", members: "All members", shared: "Shared" } as const;

/**
 * /spaces/:spaceId/notes/:noteId: a note, inside its space's page (whose bar shows its
 * parents). The text on the left; properties, tags, who can read it, and the notes inside
 * and mentioning it in a rail on the right.
 */
export default function NotePage(props: RouteProps<"/spaces/:spaceId/notes/:noteId", ReturnType<typeof load>>) {
    const note = () => props.data();
    const base = () => `/spaces/${note().spaceId}` as const;
    const hasRail = () =>
        note().portrait !== null ||
        note().properties.length > 0 ||
        note().tags.length > 0 ||
        note().canEdit ||
        note().children.length > 0 ||
        note().backlinks.length > 0;

    const [pinError, setPinError] = createSignal<string | null>(null);
    async function pin(pinned: boolean) {
        setPinError(null);
        try {
            await rpc.api.notes.pin({ noteId: props.params.noteId, pinned });
        } catch (failure) {
            setPinError(messageFor(failure));
        }
    }

    return (
        <article id="note" class={styles.article}>
            <Title>{note().title} · numsgil.co</Title>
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
                            New note inside
                        </Link>
                        {/* Two buttons, so the click handler never reads the live note. */}
                        <Show
                            when={note().pinnedAt}
                            fallback={
                                <button
                                    id="note-pin"
                                    type="button"
                                    class={button({ tone: "ghost", size: "sm" })}
                                    title="Show it on the space's front page"
                                    onClick={() => void pin(true)}
                                >
                                    Pin
                                </button>
                            }
                        >
                            <button
                                id="note-pin"
                                type="button"
                                class={button({ tone: "ghost", size: "sm" })}
                                aria-pressed="true"
                                title="Take it off the space's front page"
                                onClick={() => void pin(false)}
                            >
                                Unpin
                            </button>
                        </Show>
                    </div>
                </Show>
            </header>
            <Show when={pinError()}>
                <p class={alert().root} role="alert">
                    {pinError()}
                </p>
            </Show>
            <div class={styles.columns}>
                <Show when={note().html.trim() !== ""} fallback={<p class={styles.hint}>This note has no text yet.</p>}>
                    <NoteBody id="note-body" html={note().html} />
                </Show>
                <Show when={hasRail()}>
                    <aside class={`${panel()} ${styles.rail}`} aria-label="About this note">
                        <Show when={note().portrait}>
                            {(image) => (
                                <img
                                    id="note-portrait"
                                    class={styles.portrait}
                                    src={image().url}
                                    alt={`Portrait: ${note().title}`}
                                />
                            )}
                        </Show>
                        <Show when={note().properties.length > 0}>
                            <section>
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
                            </section>
                        </Show>
                        <Show when={note().tags.length > 0 || note().canEdit}>
                            <section>
                                <div class={styles.tags}>
                                    <For each={note().tags}>
                                        {(name) => <span class={tag({ tone: "sky" })}>{name}</span>}
                                    </For>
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
                            </section>
                        </Show>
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
                    </aside>
                </Show>
            </div>
        </article>
    );
}
