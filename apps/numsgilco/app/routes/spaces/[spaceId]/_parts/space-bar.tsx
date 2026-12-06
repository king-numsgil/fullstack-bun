import { createMemo, createSignal, For, Show } from "solid-js";
import { css } from "@/styled-system/css";
import { bareButton, button } from "@/styled-system/recipes";
import { Link, location } from "@/app/router.ts";

interface TreeNote {
    id: string;
    parentId: string | null;
    title: string;
}

/** Where in the space the page is, from its address. */
type Where =
    | { kind: "note" | "edit" | "history"; id: string }
    | { kind: "new"; parentId: string | null }
    | { kind: "members" | "trash" | "other" };

function where(pathname: string, search: string): Where {
    const note = /\/(notes|edit|history)\/([0-9A-Z]{26})$/.exec(pathname);
    if (note) {
        return { kind: note[1] as "note" | "edit" | "history", id: note[2] as string };
    }
    // A note not saved yet: /edit/new, under the ?parent= it was started from.
    if (pathname.endsWith("/edit/new")) {
        return { kind: "new", parentId: new URLSearchParams(search).get("parent") || null };
    }
    if (pathname.endsWith("/members")) return { kind: "members" };
    return pathname.endsWith("/trash") ? { kind: "trash" } : { kind: "other" };
}

/** The last crumb's words, on a page about the note (or the space) rather than the note itself. */
const LAST: Partial<Record<Where["kind"], string>> = {
    edit: "Edit",
    history: "History",
    new: "New note",
    members: "Members",
    trash: "Trash",
};

const styles = {
    bar: css({
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        columnGap: "4",
        rowGap: "2",
        paddingBlockEnd: "3",
        borderBottomWidth: "thin",
        borderBottomStyle: "solid",
        borderBottomColor: "line",
    }),
    // Both lists (the trail and the parents inside it) separate their items with "›".
    crumbs: css({
        display: "flex",
        flexWrap: "wrap",
        alignItems: "baseline",
        gap: "2",
        minWidth: "0",
        margin: "0",
        fontSize: "sm",
        color: "muted",
        "& li": { display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2", minWidth: "0" },
        "& li + li::before": { content: '"›"', color: "line" },
        "& a": { color: "muted", textDecoration: "none", _hover: { color: "fg" } },
    }),
    space: css({ fontWeight: "semibold" }),
    here: css({ color: "fg", overflowWrap: "anywhere" }),
    more: css({ paddingInline: "1" }),
};

/**
 * The line across the top of a space's pages (all but its own front page): the space,
 * the open note's parents and the note, then the page (Edit, History, Trash...), with
 * New note on the right (not in the editor). A deep note shows its
 * first parent, "…" and the last two, until "…" is clicked. The space's settings (rename,
 * members) are on its front page, which its name links to.
 */
export function SpaceBar(props: { spaceId: string; name: string; tree: TreeNote[]; canEdit: boolean }) {
    const base = () => `/spaces/${props.spaceId}` as const;
    const at = createMemo(() => where(location().pathname, location().search));
    const byId = createMemo(() => new Map(props.tree.map((note) => [note.id, note])));

    /** A note's parents, outermost first, then the note itself; those not in the tree are left out. */
    function lineage(id: string | null): TreeNote[] {
        const line: TreeNote[] = [];
        for (let note = id ? byId().get(id) : undefined; note && line.length < 1000;) {
            line.unshift(note);
            note = note.parentId ? byId().get(note.parentId) : undefined;
        }
        return line;
    }

    const current = (): TreeNote | null => {
        const here = at();
        return "id" in here ? (byId().get(here.id) ?? null) : null;
    };
    const parents = (): TreeNote[] => {
        const here = at();
        if (here.kind === "new") {
            return lineage(here.parentId);
        }
        return current() ? lineage(current()?.id ?? null).slice(0, -1) : [];
    };
    const last = (): string | null => LAST[at().kind] ?? null;

    // "…" opens the whole line for the note it was clicked on.
    const [expandedFor, setExpandedFor] = createSignal<string | null>(null);
    const shown = (): (TreeNote | "more")[] => {
        const list = parents();
        const key = location().pathname + location().search;
        return expandedFor() === key || list.length <= 4 ? list : [list[0] as TreeNote, "more", ...list.slice(-2)];
    };

    return (
        <nav id="space-bar" class={styles.bar} aria-label="Where you are">
            <ol class={styles.crumbs}>
                <li>
                    <Link href={base()} class={styles.space}>
                        {props.name}
                    </Link>
                </li>
                <Show when={parents().length > 0}>
                    <li>
                        <ol id="note-ancestors" class={styles.crumbs} aria-label="Parents">
                            <For each={shown()}>
                                {(crumb) =>
                                    crumb === "more" ? (
                                        <li>
                                            <button
                                                id="note-ancestors-more"
                                                type="button"
                                                class={`${bareButton()} ${styles.more}`}
                                                title={`Show all ${parents().length} parents`}
                                                onClick={() => setExpandedFor(location().pathname + location().search)}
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
                    </li>
                </Show>
                <Show when={current()}>
                    {(note) => (
                        <li>
                            <Show when={last()} fallback={<span class={styles.here}>{note().title}</span>}>
                                <Link href={`${base()}/notes/${note().id}`}>{note().title}</Link>
                            </Show>
                        </li>
                    )}
                </Show>
                <Show when={last()}>
                    {(label) => (
                        <li>
                            <span class={styles.here}>{label()}</span>
                        </li>
                    )}
                </Show>
            </ol>
            {/* Not while writing one: it would leave the editor. */}
            <Show when={props.canEdit && at().kind !== "new" && at().kind !== "edit"}>
                <Link href={`${base()}/edit/new`} class={button({ tone: "primary", size: "sm" })}>
                    New note
                </Link>
            </Show>
        </nav>
    );
}
