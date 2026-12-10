// Deleted notes (note_trash), kept TRASH_DAYS days for the space's owner and editors to
// restore. A trashed note's content is its last version (note_versions); restoring writes
// it back under its own id, so links by title and its history carry on.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { RpcError } from "@numsgil/framework/errors";
import { isDuplicateTitle, saveLinksAndShares, type Property } from "./notes.ts";
import { requireRole, type Visibility } from "./policies.ts";
import type { Ulid } from "./ulid.ts";
import { recordVersion } from "./versions.ts";

export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;

export interface TrashedNote {
    id: Ulid;
    title: string;
    deletedAt: Date;
    deletedBy: string | null;
    /** When the daily sweep empties it for good. */
    purgeAt: Date;
}

/** The trash row of a note, if the viewer may restore it (owner or editor of its space); NOT_FOUND otherwise. */
async function trashed(db: SQL, viewer: SessionUser, noteId: Ulid) {
    const [row] = await db<
        { spaceId: Ulid; title: string; sharedWith: number[]; createdBy: number | null; children: Ulid[] }[]
    >`
        select space_id as "spaceId", title, shared_with as "sharedWith", created_by as "createdBy",
            children::text[] as children
        from note_trash where note_id = ${noteId}`;
    if (!row) throw new RpcError("NOT_FOUND", `No note ${noteId} in the trash`);
    await requireRole(db, row.spaceId, viewer, ["owner", "editor"]);
    return row;
}

export const trash = {
    /** A space's trash, most recently deleted first (owner and editors). */
    async list(db: SQL, viewer: SessionUser, spaceId: Ulid): Promise<TrashedNote[]> {
        await requireRole(db, spaceId, viewer, ["owner", "editor"]);
        const rows = await db<Omit<TrashedNote, "purgeAt">[]>`
            select t.note_id as id, t.title, t.deleted_at as "deletedAt", u.username as "deletedBy"
            from note_trash t left join users u on u.id = t.deleted_by
            where t.space_id = ${spaceId} order by t.deleted_at desc`;
        return rows.map((row) => ({ ...row, purgeAt: new Date(row.deletedAt.getTime() + TRASH_DAYS * DAY_MS) }));
    },

    /**
     * Puts a note back as it was last saved, under its parent if that is still there (else
     * at the top), shared with whoever it was and still a member. Its children come back under
     * it if they are still at the top, where deleting moved them (one moved elsewhere since
     * stays there, and so does one that became its ancestor). CONFLICT when another note has
     * taken its title since.
     */
    async restore(db: SQL, viewer: SessionUser, noteId: Ulid): Promise<{ id: Ulid; spaceId: Ulid }> {
        const row = await trashed(db, viewer, noteId);
        try {
            return await db.begin(async (tx) => {
                const [last] = await tx<
                    {
                        version: number;
                        title: string;
                        body: string;
                        tags: string[];
                        properties: Property[];
                        parentId: Ulid | null;
                        visibility: Visibility;
                        portraitId: Ulid | null;
                    }[]
                >`
                    select v.version, v.title, v.body, v.tags, v.properties,
                        (select p.id from notes p where p.id = v.parent_id and p.space_id = v.space_id) as "parentId",
                        v.visibility,
                        (select f.id from files f where f.id = v.portrait_id and f.space_id = v.space_id) as "portraitId"
                    from note_versions v where v.note_id = ${noteId} order by v.version desc limit 1`;
                if (!last) throw new RpcError("NOT_FOUND", `Nothing left of note ${noteId} to restore`);
                await tx`
                    insert into notes (id, space_id, parent_id, title, body, tags, properties, visibility, portrait_id,
                        version, created_by)
                    values (${noteId}, ${row.spaceId}, ${last.parentId}, ${last.title}, ${last.body}, ${last.tags},
                        ${last.properties}, ${last.visibility}, ${last.portraitId}, ${last.version + 1},
                        ${row.createdBy})`;
                await saveLinksAndShares(tx, noteId, row.spaceId, {
                    body: last.body,
                    visibility: last.visibility,
                    sharedWith: row.sharedWith,
                });
                // Like moving them to the top, not a change to their content: no new versions.
                if (row.children.length > 0) {
                    await tx`
                        with recursive ancestors (id) as (
                            select parent_id from notes where id = ${noteId}
                            union
                            select n.parent_id from notes n join ancestors a on n.id = a.id
                        )
                        update notes set parent_id = ${noteId}
                        where space_id = ${row.spaceId} and parent_id is null and id = any(${row.children})
                            and id not in (select id from ancestors where id is not null)`;
                }
                await recordVersion(tx, noteId, "untrash", viewer.id);
                await tx`delete from note_trash where note_id = ${noteId}`;
                return { id: noteId, spaceId: row.spaceId };
            });
        } catch (error) {
            if (isDuplicateTitle(error)) {
                throw new RpcError(
                    "CONFLICT",
                    `A note called "${row.title}" exists again in this space: rename it, then restore this one`,
                );
            }
            throw error;
        }
    },

    /** Deletes a trashed note for good, its history with it. */
    async forget(db: SQL, viewer: SessionUser, noteId: Ulid): Promise<{ spaceId: Ulid }> {
        const row = await trashed(db, viewer, noteId);
        await db.begin(async (tx) => {
            await tx`delete from note_versions where note_id = ${noteId}`;
            await tx`delete from note_trash where note_id = ${noteId}`;
        });
        return { spaceId: row.spaceId };
    },

    /** Empties what has been in the trash longer than TRASH_DAYS (the daily sweep). Returns how many notes. */
    async purge(db: SQL, now = Date.now()): Promise<number> {
        const before = new Date(now - TRASH_DAYS * DAY_MS);
        return await db.begin(async (tx) => {
            const gone = await tx<{ id: Ulid }[]>`
                delete from note_trash where deleted_at < ${before} returning note_id as id`;
            if (gone.length > 0) {
                await tx`delete from note_versions where note_id = any(${gone.map((note) => note.id)})`;
            }
            return gone.length;
        });
    },
};
