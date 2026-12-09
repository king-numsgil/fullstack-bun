// The notes a query sees: those of one space the reader may read (notesVisibleTo), as
// QueryNotes. One query costs this one read; everything after it runs in memory. A note's
// values and functions come from its `vars` column (its ```vars blocks), never its body.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { fromStored, type QueryNote, type StoredNote } from "@/app/markdown/compute/note.ts";
import { notesVisibleTo } from "../policies.ts";
import { ulidTime, type Ulid } from "../ulid.ts";

/** The notes of `spaceId` that `viewer` may read, vars as written: what a page with controls recomputes with. */
export async function loadStoredNotes(db: SQL, viewer: SessionUser, spaceId: Ulid): Promise<StoredNote[]> {
    const rows = await db<(Omit<StoredNote, "created" | "updated" | "href"> & { updatedAt: Date })[]>`
        select notes.id, notes.title, notes.tags, notes.properties, notes.parent_id as "parentId",
            notes.updated_at as "updatedAt", f.url as "portraitUrl", u.username as owner,
            notes.vars as "varsBlocks"
        from notes left join files f on f.id = notes.portrait_id left join users u on u.id = notes.created_by
        where notes.space_id = ${spaceId} and ${notesVisibleTo(db, viewer)}`;
    return rows.map(({ updatedAt, ...row }) => ({
        ...row,
        created: ulidTime(row.id).toISOString(),
        updated: updatedAt.toISOString(),
        href: `/spaces/${spaceId}/notes/${row.id}`,
    }));
}

export async function loadQueryNotes(db: SQL, viewer: SessionUser, spaceId: Ulid): Promise<QueryNote[]> {
    return (await loadStoredNotes(db, viewer, spaceId)).map(fromStored);
}
