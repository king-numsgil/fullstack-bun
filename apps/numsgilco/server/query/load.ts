// The notes a query sees: those of one space the reader may read (notesVisibleTo), as
// QueryNotes. One query costs this one read; everything after it runs in memory.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { notesVisibleTo } from "../policies.ts";
import { ulidTime, type Ulid } from "../ulid.ts";
import type { QueryNote } from "./fields.ts";

export async function loadQueryNotes(db: SQL, viewer: SessionUser, spaceId: Ulid): Promise<QueryNote[]> {
    const rows = await db<(Omit<QueryNote, "created" | "updated" | "href"> & { updatedAt: Date })[]>`
        select notes.id, notes.title, notes.tags, notes.properties, notes.parent_id as "parentId",
            notes.updated_at as "updatedAt", f.url as "portraitUrl", u.username as owner
        from notes left join files f on f.id = notes.portrait_id left join users u on u.id = notes.created_by
        where notes.space_id = ${spaceId} and ${notesVisibleTo(db, viewer)}`;
    return rows.map(({ updatedAt, ...row }) => ({
        ...row,
        created: ulidTime(row.id).toISOString(),
        updated: updatedAt.toISOString(),
        href: `/spaces/${spaceId}/notes/${row.id}`,
    }));
}
