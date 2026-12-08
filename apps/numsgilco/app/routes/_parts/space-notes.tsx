import { createMemo, createSignal, For, Show } from "solid-js";
import { noAutofill } from "@numsgil/design";
import { createLiveQuery } from "@numsgil/framework/rpc/solid";
import { css } from "@/styled-system/css";
import { bareButton, sidebarLink, tag } from "@/styled-system/recipes";
import { Link, location } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";
import { activeTag as sharedTag, setActiveTag as setSharedTag } from "./note-filter.ts";
import { NoteTree } from "./tree.tsx";

const styles = {
    box: css({ display: "grid", gap: "2", paddingInline: "1" }),
    filter: css({ fontSize: "sm", paddingBlock: "1.5" }),
    tags: css({ display: "flex", flexWrap: "wrap", gap: "1", "& button": { cursor: "pointer" } }),
    heading: css({ textStyle: "label", fontSize: "xs", color: "muted", margin: "0", paddingInline: "2" }),
    hint: css({ color: "muted", fontSize: "sm", margin: "0", paddingInline: "2" }),
    more: css({ textStyle: "label", fontSize: "xs", paddingInline: "1" }),
};

/** How many tags show before "All N". */
const TAG_LIMIT = 12;

/**
 * The open space's notes, in the app's sidebar: a filter on titles (Enter searches the
 * text too), its tags, and the tree.
 */
export function SpaceNotes(props: { spaceId: string }) {
    const tree = createLiveQuery(rpc, "notes.tree", () => ({ spaceId: props.spaceId }));
    const [filter, setFilter] = createSignal("");
    const activeTag = () => sharedTag(props.spaceId);
    const setActiveTag = (name: string | null) => setSharedTag(props.spaceId, name);
    const [results, setResults] = createSignal<{ id: string; title: string }[] | null>(null);

    const [allTags, setAllTags] = createSignal(false);
    /** The note open in the page (shown or edited), so the tree opens the way to it. */
    const currentId = () => /\/(?:notes|edit)\/([0-9A-Z]{26})/.exec(location().pathname)?.[1] ?? null;

    /** Most used first: a big space has too many tags to show them all. */
    const tags = createMemo(() => {
        const counts = new Map<string, number>();
        for (const note of tree()) {
            for (const name of note.tags) counts.set(name, (counts.get(name) ?? 0) + 1);
        }
        return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    });
    const shownTags = () => {
        const list = allTags() ? tags() : tags().slice(0, TAG_LIMIT);
        const active = activeTag();
        // The selected tag stays visible even when it is not among the first.
        return active && !list.some(([name]) => name === active)
            ? [...list, ...tags().filter(([name]) => name === active)]
            : list;
    };
    const shown = () => {
        const text = filter().trim().toLowerCase();
        const name = activeTag();
        return tree().filter(
            (note) =>
                (text === "" || note.title.toLowerCase().includes(text)) && (name === null || note.tags.includes(name)),
        );
    };

    async function search(event: SubmitEvent) {
        event.preventDefault();
        const text = filter().trim();
        setResults(text === "" ? null : await rpc.api.notes.search({ spaceId: props.spaceId, text }));
    }

    return (
        <div class={styles.box}>
            <form onSubmit={search}>
                <input
                    {...noAutofill}
                    id="note-filter"
                    class={styles.filter}
                    type="search"
                    aria-label="Filter notes by title, Enter to search their text"
                    placeholder="Filter notes…"
                    title="Filters titles as you type; Enter searches the text too"
                    value={filter()}
                    onInput={(event) => {
                        setFilter(event.currentTarget.value);
                        setResults(null);
                    }}
                    onKeyDown={(event) => {
                        // Escape empties the filter (and the tag), the whole tree back.
                        if (event.key === "Escape" && (filter() !== "" || activeTag() !== null)) {
                            event.preventDefault();
                            setFilter("");
                            setResults(null);
                            setActiveTag(null);
                        }
                    }}
                />
            </form>
            <Show when={filter().trim() !== "" && results() === null}>
                <p id="note-filter-hint" class={styles.hint}>
                    Enter searches the text too.
                </p>
            </Show>
            <Show when={results()}>
                {(found) => (
                    <div id="search-results">
                        <h3 class={styles.heading}>Text matches</h3>
                        <Show when={found().length > 0} fallback={<p class={styles.hint}>Nothing contains that.</p>}>
                            <For each={found()}>
                                {(note) => (
                                    <Link href={`/spaces/${props.spaceId}/notes/${note.id}`} class={sidebarLink()}>
                                        {note.title}
                                    </Link>
                                )}
                            </For>
                        </Show>
                    </div>
                )}
            </Show>
            <Show when={tags().length > 0}>
                <div class={styles.tags} aria-label="Tags">
                    <For each={shownTags()}>
                        {([name, count]) => (
                            <button
                                type="button"
                                class={activeTag() === name ? tag({ tone: "accent" }) : tag({ tone: "muted" })}
                                aria-pressed={activeTag() === name ? "true" : "false"}
                                onClick={() => setActiveTag(activeTag() === name ? null : name)}
                            >
                                {name} · {count}
                            </button>
                        )}
                    </For>
                    <Show when={tags().length > TAG_LIMIT}>
                        <button
                            id="all-tags"
                            type="button"
                            class={`${bareButton()} ${styles.more}`}
                            aria-expanded={allTags() ? "true" : "false"}
                            onClick={() => setAllTags(!allTags())}
                        >
                            {allTags() ? "Fewer" : `All ${tags().length}`}
                        </button>
                    </Show>
                </div>
            </Show>
            <nav id="note-tree" aria-label="Notes">
                <Show when={shown().length > 0} fallback={<p class={styles.hint}>No notes to show.</p>}>
                    <NoteTree
                        spaceId={props.spaceId}
                        currentId={currentId()}
                        notes={shown()}
                        flat={filter().trim() !== "" || activeTag() !== null}
                    />
                </Show>
            </nav>
        </div>
    );
}
