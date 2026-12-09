import { Ellipsis, History, Pin, PinOff, Trash2 } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { createEffect, createSignal, For, Show } from "solid-js";
import { Menu, revealSidebar } from "@numsgil/design";
import type { RouteProps } from "@numsgil/framework/router";
import { css } from "@/styled-system/css";
import { alert, button, menu, panel, tag } from "@/styled-system/recipes";
import { messageFor } from "@/app/errors.ts";
import { Link, navigate, preload } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { setActiveTag } from "@/app/routes/_parts/note-filter.ts";
import { mergeProperties } from "@/app/markdown/compute/controls.ts";
import { ControlsBar } from "../../_parts/controls-bar.tsx";
import { NoteBody } from "../../_parts/note-body.tsx";
import { overridesOf } from "../../_parts/overrides.ts";
import { railStyles } from "../../_parts/rail-styles.ts";
import type { load } from "./route.ts";

const styles = {
    article: css({ display: "grid", gap: "6" }),
    head: css({ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "3" }),
    title: css({ margin: "0", fontSize: "4xl", overflowWrap: "anywhere" }),
    actions: css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2" }),
    danger: css({ color: "danger", _hover: { color: "danger" } }),
    ...railStyles,
    properties: css({
        display: "grid",
        gridTemplateColumns: "max-content minmax(0, 1fr)",
        columnGap: "4",
        rowGap: "1.5",
        // Key and value in different fonts and sizes: line them up on their text, not their boxes.
        alignItems: "baseline",
        margin: "0",
        "& dt": { textStyle: "label", color: "muted" },
        "& dd": { margin: "0", overflowWrap: "anywhere" },
        // Set by a control, not saved: the bar over the note says so too.
        "& dd[data-changed]": { color: "gold", fontWeight: "semibold" },
    }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1.5" }),
    tagButton: css({ cursor: "pointer" }),
    hint: css({ color: "muted", margin: "0" }),
};

const VISIBILITY_LABEL = { private: "Private", members: "All members", shared: "Shared" } as const;

/**
 * /spaces/:spaceId/notes/:noteId: a note, inside its space's page (whose bar shows its
 * parents). The text on the left; properties, tags, who can read it, its children and the
 * notes mentioning it in a rail on the right. Edit and New child note in its header, the rest
 * (pin, history, delete) in its "⋯" menu.
 */
export default function NotePage(props: RouteProps<"/spaces/:spaceId/notes/:noteId", ReturnType<typeof load>>) {
    const note = () => props.data();
    const base = () => `/spaces/${note().spaceId}` as const;
    // The note's properties, with what its controls were moved to (not saved) marked.
    const properties = () => {
        const overrides = overridesOf(note().id);
        const changed = new Set([...overrides.keys()].map((key) => key.toLowerCase()));
        return mergeProperties(note().properties, overrides).map((property) => ({
            ...property,
            changed: changed.has(property.key.toLowerCase()),
        }));
    };
    const hasRail = () =>
        note().portrait !== null ||
        properties().length > 0 ||
        note().tags.length > 0 ||
        note().canEdit ||
        note().children.length > 0 ||
        note().backlinks.length > 0;

    // Those who can edit get the editor (CodeMirror and all) downloaded while the page is idle.
    createEffect(
        () => (note().canEdit ? `${base()}/edit/${note().id}` : null),
        (href) => {
            if (href === null) return;
            const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 200));
            idle(() => preload(href));
        },
    );

    const m = menu();
    const [actionError, setActionError] = createSignal<string | null>(null);
    async function pin(pinned: boolean) {
        setActionError(null);
        try {
            await rpc.api.notes.pin({ noteId: props.params.noteId, pinned });
        } catch (failure) {
            setActionError(messageFor(failure));
        }
    }

    /** To the trash, then back where the note was: its parent, or the space. */
    async function remove(title: string, parentId: string) {
        if (!confirm(`Delete "${title}"? It goes to the space's trash for 30 days; its children move to the top.`)) {
            return;
        }
        setActionError(null);
        const space = `/spaces/${props.params.spaceId}` as const;
        try {
            await rpc.api.notes.remove({ noteId: props.params.noteId });
            navigate(parentId === "" ? space : `${space}/notes/${parentId}`, { replace: true });
        } catch (failure) {
            setActionError(messageFor(failure));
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
                        <Link id="note-edit" href={`${base()}/edit/${note().id}`} class={button({ size: "sm" })}>
                            Edit
                        </Link>
                        <Link
                            href={`${base()}/edit/new?parent=${note().id}`}
                            class={button({ tone: "ghost", size: "sm" })}
                        >
                            New child note
                        </Link>
                        <Menu
                            id="note-more"
                            label="More actions"
                            align="end"
                            class={button({ tone: "ghost", size: "icon" })}
                            trigger={<Ellipsis size={18} aria-hidden="true" />}
                        >
                            {/* Two buttons, so the click handler never reads the live note. */}
                            <Show
                                when={note().pinnedAt}
                                fallback={
                                    <button id="note-pin" type="button" class={m.item} onClick={() => void pin(true)}>
                                        <Pin size={16} aria-hidden="true" /> Pin to the front page
                                    </button>
                                }
                            >
                                <button
                                    id="note-pin"
                                    type="button"
                                    class={m.item}
                                    aria-pressed="true"
                                    onClick={() => void pin(false)}
                                >
                                    <PinOff size={16} aria-hidden="true" /> Unpin from the front page
                                </button>
                            </Show>
                            <Link id="note-history-link" href={`${base()}/history/${note().id}`} class={m.item}>
                                <History size={16} aria-hidden="true" /> History
                            </Link>
                            <hr class={m.separator} />
                            <button
                                id="note-delete"
                                type="button"
                                class={`${m.item} ${styles.danger}`}
                                // From the button: a live query read in a handler throws while it refetches.
                                data-title={note().title}
                                data-parent={note().parentId ?? ""}
                                onClick={(event) =>
                                    void remove(
                                        event.currentTarget.dataset.title ?? "",
                                        event.currentTarget.dataset.parent ?? "",
                                    )
                                }
                            >
                                <Trash2 size={16} aria-hidden="true" /> Delete
                            </button>
                        </Menu>
                    </div>
                </Show>
            </header>
            <Show when={actionError()}>
                <p class={alert().root} role="alert">
                    {actionError()}
                </p>
            </Show>
            <ControlsBar noteId={note().id} version={note().version} canEdit={note().canEdit} />
            <div class={styles.columns}>
                <Show when={note().html.trim() !== ""} fallback={<p class={styles.hint}>This note has no text yet.</p>}>
                    <NoteBody
                        id="note-body"
                        html={note().html}
                        live={{ spaceId: note().spaceId, noteId: note().id, fetched: note() }}
                    />
                </Show>
                <Show when={hasRail()}>
                    <aside class={`${panel()} ${styles.rail} ${styles.railTop}`} aria-label="About this note">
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
                        <Show when={properties().length > 0}>
                            <section>
                                <dl id="note-properties" class={styles.properties}>
                                    <For each={properties()}>
                                        {(property) => (
                                            <>
                                                <dt>{property.key}</dt>
                                                <dd data-changed={property.changed ? "" : undefined}>
                                                    {property.value}
                                                </dd>
                                            </>
                                        )}
                                    </For>
                                </dl>
                            </section>
                        </Show>
                        <Show when={note().tags.length > 0 || note().canEdit}>
                            <section>
                                <div class={styles.tags}>
                                    {/* Each filters the sidebar's notes by itself. */}
                                    <For each={note().tags}>
                                        {(name) => (
                                            <button
                                                type="button"
                                                class={`${tag({ tone: "sky" })} ${styles.tagButton}`}
                                                title={`Show the notes tagged ${name}`}
                                                data-tag={name}
                                                onClick={(event) => {
                                                    setActiveTag(
                                                        props.params.spaceId,
                                                        event.currentTarget.dataset.tag ?? null,
                                                    );
                                                    revealSidebar();
                                                }}
                                            >
                                                {name}
                                            </button>
                                        )}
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
                                <h3>Children</h3>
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
