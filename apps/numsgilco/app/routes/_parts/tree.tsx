import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import { ChevronIcon } from "@numsgil/design";
import { css } from "@/styled-system/css";
import { bareButton, sidebarLink } from "@/styled-system/recipes";
import { Link } from "@/app/router.ts";

export interface TreeNote {
    id: string;
    parentId: string | null;
    title: string;
}

/** Past this depth, levels stop moving right: a deep note keeps room for its title. */
const MAX_INDENT = 8;

const styles = {
    list: css({ display: "grid", gap: "0.5" }),
    // Each level in a little, along a guide line.
    nested: css({
        display: "grid",
        gap: "0.5",
        marginInlineStart: "2.5",
        borderInlineStartWidth: "thin",
        borderInlineStartStyle: "solid",
        borderInlineStartColor: "line",
    }),
    deep: css({ display: "grid", gap: "0.5" }),
    row: css({ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", alignItems: "center" }),
    toggle: css({
        width: "5",
        height: "5",
        "& svg": { transitionProperty: "transform", transitionDuration: "fast", transitionTimingFunction: "out" },
        "&[aria-expanded=true] svg": { transform: "rotate(90deg)" },
    }),
    spacer: css({ width: "5" }),
    link: css({ paddingInlineStart: "1" }),
    // One line; the full title shows on hover.
    title: css({ display: "block", minWidth: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }),
};

/**
 * Notes nested under their parents, collapsed except on the way to the open note. A note
 * whose parent the reader cannot see shows at the top, so nothing they may read is
 * unreachable. `flat` lists them all at the top (while filtering).
 */
export function NoteTree(props: { spaceId: string; notes: TreeNote[]; flat?: boolean; currentId?: string | null }) {
    // Built once per list, not per branch: a big space has thousands of notes.
    const byParent = createMemo(() => {
        const visible = new Set(props.notes.map((note) => note.id));
        const map = new Map<string | null, TreeNote[]>();
        for (const note of props.notes) {
            const parent = !props.flat && note.parentId !== null && visible.has(note.parentId) ? note.parentId : null;
            const siblings = map.get(parent);
            if (siblings) siblings.push(note);
            else map.set(parent, [note]);
        }
        return map;
    });
    /** The open note and its parents, open by default: its branch unrolls, down to its own children. */
    const onPath = createMemo(() => {
        const parentOf = new Map(props.notes.map((note) => [note.id, note.parentId]));
        const path = new Set<string>();
        let id = props.currentId && parentOf.has(props.currentId) ? props.currentId : null;
        while (id && !path.has(id)) {
            path.add(id);
            id = parentOf.get(id) ?? null;
        }
        return path;
    });
    // The open note in view in the sidebar: in a big space, its branch can be far down.
    let root: HTMLDivElement | undefined;
    createEffect(
        () => props.currentId,
        (id) => {
            if (!id) return;
            requestAnimationFrame(() => {
                const row = root?.querySelector<HTMLElement>(`[data-note="${id}"] > div`);
                if (row) revealInScroller(row);
            });
        },
    );

    // What the reader opened or closed themselves wins over the default, until a note on that
    // branch is opened: the way to it unrolls again.
    const [toggled, setToggled] = createSignal(new Map<string, boolean>());
    const isOpen = (id: string) => toggled().get(id) ?? onPath().has(id);
    const toggle = (id: string) => setToggled((map) => new Map(map).set(id, !isOpen(id)));
    // On opening a note only: a refetch of the tree must not undo what the reader just closed.
    createEffect(
        () => props.currentId,
        () => {
            const path = untrack(onPath);
            setToggled((map) => {
                if (![...path].some((id) => map.get(id) === false)) return map;
                const next = new Map(map);
                for (const id of path) next.delete(id);
                return next;
            });
        },
    );

    function Branch(branchProps: { parentId: string | null; depth: number }) {
        const listClass = () =>
            branchProps.depth === 0 ? styles.list : branchProps.depth <= MAX_INDENT ? styles.nested : styles.deep;
        return (
            <ul class={listClass()}>
                {/* Keyed by id: a refetch brings new objects, and rows must not be rebuilt for that. */}
                <For each={byParent().get(branchProps.parentId) ?? []} keyed={(note) => note.id}>
                    {/*
                     * Read props only inside the JSX: the callback's own body is untracked, and
                     * props.spaceId comes from a live query, which throws there while it refetches.
                     */}
                    {(note) => (
                        <li data-note={note().id}>
                            <div class={styles.row}>
                                <Show
                                    when={!props.flat && byParent().has(note().id)}
                                    fallback={<span class={styles.spacer} />}
                                >
                                    <button
                                        type="button"
                                        class={`${bareButton()} ${styles.toggle}`}
                                        aria-expanded={isOpen(note().id) ? "true" : "false"}
                                        aria-label={`${isOpen(note().id) ? "Collapse" : "Expand"} ${note().title}`}
                                        onClick={() => toggle(note().id)}
                                    >
                                        <ChevronIcon />
                                    </button>
                                </Show>
                                {/* Link marks the current page with aria-current on its own. */}
                                <Link
                                    href={`/spaces/${props.spaceId}/notes/${note().id}`}
                                    class={`${sidebarLink()} ${styles.link}`}
                                >
                                    <span class={styles.title} title={note().title}>
                                        {note().title}
                                    </span>
                                </Link>
                            </div>
                            <Show when={!props.flat && byParent().has(note().id) && isOpen(note().id)}>
                                <Branch parentId={note().id} depth={branchProps.depth + 1} />
                            </Show>
                        </li>
                    )}
                </For>
            </ul>
        );
    }

    return (
        <div ref={(element) => (root = element)}>
            <Branch parentId={null} depth={0} />
        </div>
    );
}

/**
 * Scrolls the nearest scrolling ancestor (the sidebar) just enough to show `element`.
 * Not `scrollIntoView`, which also scrolls the window, and the hidden drawer on phones.
 */
function revealInScroller(element: HTMLElement) {
    let scroller = element.parentElement;
    while (
        scroller &&
        !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))
    ) {
        scroller = scroller.parentElement;
    }
    if (!scroller || scroller === document.documentElement || scroller === document.body) return;
    const box = scroller.getBoundingClientRect();
    const target = element.getBoundingClientRect();
    if (target.top < box.top) {
        scroller.scrollTop += target.top - box.top - target.height;
    } else if (target.bottom > box.bottom) {
        scroller.scrollTop += target.bottom - box.bottom + target.height;
    }
}
