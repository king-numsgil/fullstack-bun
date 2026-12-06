import { createSignal } from "solid-js";

/**
 * The tag the sidebar's notes are filtered by, for one space. Shared, so a tag clicked on a
 * note's page filters the sidebar, and kept while moving between that space's notes.
 */
const [filter, setFilter] = createSignal<{ spaceId: string; tag: string } | null>(null);

/** The tag chosen in this space, if any. */
export function activeTag(spaceId: string): string | null {
    const current = filter();
    return current?.spaceId === spaceId ? current.tag : null;
}

/** Filters the space's notes by `tag`, or stops filtering (null). */
export function setActiveTag(spaceId: string, tag: string | null): void {
    setFilter(tag === null ? null : { spaceId, tag });
}
