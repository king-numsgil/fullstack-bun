// A note's history (note_versions), for its space's owner and editors only: readers never
// see past versions, which may hold what was cut on purpose or written while it was private.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { RpcError } from "@numsgil/framework/errors";
import { linkResolver, notes, refusal, type Property } from "./notes.ts";
import { notesEditableBy, type Visibility } from "./policies.ts";
import { renderMarkdown } from "./markdown.ts";
import { loadRenderData } from "./render.ts";
import type { Ulid } from "./ulid.ts";
import type { VersionReason } from "./versions.ts";

export interface VersionSummary {
    version: number;
    title: string;
    reason: VersionReason;
    savedAt: Date;
    /** Who saved it; null when unknown (versions from before history, deleted users). */
    savedBy: string | null;
    /** The body's length, to show how much changed. */
    size: number;
}

export interface VersionDetail extends VersionSummary {
    body: string;
    tags: string[];
    properties: Property[];
    /** The body rendered now: links and queries resolve against today's notes. */
    html: string;
}

/** The note, if the viewer may change it (owner and editors); refused otherwise like a save would be. */
async function editable(db: SQL, viewer: SessionUser, noteId: Ulid): Promise<{ spaceId: Ulid; version: number }> {
    const [note] = await db<{ spaceId: Ulid; version: number }[]>`
        select space_id as "spaceId", version from notes where id = ${noteId} and ${notesEditableBy(db, viewer)}`;
    if (!note) throw await refusal(db, viewer, noteId);
    return note;
}

const SUMMARY = (db: SQL) =>
    db`v.version, v.title, v.reason, v.saved_at as "savedAt", u.username as "savedBy", length(v.body) as size`;

export const history = {
    /** Every version of a note, newest first, and the one it is at. */
    async list(
        db: SQL,
        viewer: SessionUser,
        noteId: Ulid,
    ): Promise<{ spaceId: Ulid; current: number; versions: VersionSummary[] }> {
        const note = await editable(db, viewer, noteId);
        const versions = await db<VersionSummary[]>`
            select ${SUMMARY(db)} from note_versions v left join users u on u.id = v.saved_by
            where v.note_id = ${noteId} order by v.version desc`;
        return { spaceId: note.spaceId, current: note.version, versions };
    },

    /** One version, its text and how it renders today. */
    async get(db: SQL, viewer: SessionUser, noteId: Ulid, version: number): Promise<VersionDetail> {
        const note = await editable(db, viewer, noteId);
        const [found] = await db<(VersionSummary & { body: string; tags: string[]; properties: Property[] })[]>`
            select ${SUMMARY(db)}, v.body, v.tags, v.properties
            from note_versions v left join users u on u.id = v.saved_by
            where v.note_id = ${noteId} and v.version = ${version}`;
        if (!found) throw new RpcError("NOT_FOUND", `No version ${version} of this note`);
        const [resolve, data] = await Promise.all([
            linkResolver(db, viewer, note.spaceId, found.body, true),
            // `this` is the note as it was then.
            loadRenderData(
                db,
                viewer,
                note.spaceId,
                { id: noteId, tags: found.tags, properties: found.properties },
                found.body,
            ),
        ]);
        return { ...found, html: renderMarkdown(found.body, resolve, data) };
    },

    /**
     * Brings back an older version as a new one (so a restore can be undone the same way).
     * Who it is shared with stays as it is now; a parent or portrait gone since is dropped.
     */
    async restore(
        db: SQL,
        viewer: SessionUser,
        noteId: Ulid,
        version: number,
    ): Promise<{ spaceId: Ulid; version: number }> {
        const note = await editable(db, viewer, noteId);
        const [old] = await db<
            {
                title: string;
                body: string;
                tags: string[];
                properties: Property[];
                parentId: Ulid | null;
                visibility: Visibility;
                portraitId: Ulid | null;
                parentExists: boolean;
                portraitExists: boolean;
            }[]
        >`
            select v.title, v.body, v.tags, v.properties, v.parent_id as "parentId", v.visibility,
                v.portrait_id as "portraitId",
                exists (select 1 from notes p where p.id = v.parent_id and p.space_id = v.space_id) as "parentExists",
                exists (select 1 from files f where f.id = v.portrait_id and f.space_id = v.space_id) as "portraitExists"
            from note_versions v where v.note_id = ${noteId} and v.version = ${version}`;
        if (!old) throw new RpcError("NOT_FOUND", `No version ${version} of this note`);
        const shares = await db<
            { userId: number }[]
        >`select user_id as "userId" from note_shares where note_id = ${noteId}`;
        const saved = await notes.update(
            db,
            viewer,
            noteId,
            {
                title: old.title,
                body: old.body,
                tags: old.tags,
                properties: old.properties,
                parentId: old.parentExists ? old.parentId : null,
                visibility: old.visibility,
                sharedWith: shares.map((share) => share.userId),
                portraitId: old.portraitExists ? old.portraitId : null,
            },
            { baseVersion: note.version, reason: "restore" },
        );
        return { spaceId: saved.spaceId, version: saved.version };
    },

    /** Forgets every version but the current one. Images only old versions used become free to sweep. */
    async compact(db: SQL, viewer: SessionUser, noteId: Ulid): Promise<{ spaceId: Ulid; removed: number }> {
        const note = await editable(db, viewer, noteId);
        const removed = await db<{ version: number }[]>`
            delete from note_versions where note_id = ${noteId} and version < ${note.version} returning version`;
        return { spaceId: note.spaceId, removed: removed.length };
    },
};
