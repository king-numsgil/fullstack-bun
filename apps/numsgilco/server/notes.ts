// Notes: reading them (always through notesVisibleTo), writing them (owner and editors),
// and keeping note_links and note_shares in step with each save.
import { SQL } from "bun";
import * as v from "valibot";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { linkedTitles, renderMarkdown, type LinkTarget } from "./markdown.ts";
import {
    canEdit,
    notesEditableBy,
    notesVisibleTo,
    requireRole,
    spaceRole,
    VISIBILITIES,
    type Visibility,
} from "./policies.ts";
import { ulid, ulidSchema, ulidTime, type Ulid } from "./ulid.ts";

export interface Property {
    key: string;
    value: string;
}

/** A note as lists show it. */
export interface NoteSummary {
    id: Ulid;
    parentId: Ulid | null;
    title: string;
    tags: string[];
    visibility: Visibility;
    updatedAt: Date;
    /** When it was pinned to the space's front page, or null. */
    pinnedAt: Date | null;
}

export interface NoteRef {
    id: Ulid;
    title: string;
}

/** A note as its page shows it, to this caller. */
export interface NoteDetail extends NoteSummary {
    spaceId: Ulid;
    createdAt: Date;
    /** The body, rendered for this caller: links to notes they cannot see are plain text. */
    html: string;
    properties: Property[];
    /** The parents, outermost first (those the caller cannot see are left out). */
    ancestors: NoteRef[];
    children: NoteRef[];
    /** The notes that link here. */
    backlinks: NoteRef[];
    canEdit: boolean;
    /** For editors only, null for readers: the Markdown, and who a `shared` note is shared with. */
    body: string | null;
    sharedWith: { userId: number; username: string }[] | null;
}

// Input schemas, shared by the procedures.

export const noteId = ulidSchema;
const title = v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1),
    v.maxLength(200),
    // These would break [[links]] to the note.
    v.regex(/^[^[\]|#]*$/, "A title cannot contain [ ] | or #"),
);
const tags = v.pipe(
    v.array(v.pipe(v.string(), v.trim(), v.maxLength(60))),
    v.transform((list) => {
        const seen = new Map<string, string>();
        for (const tag of list.map((t) => t.replace(/^#+/, "").trim()).filter((t) => t !== "")) {
            seen.set(tag.toLowerCase(), seen.get(tag.toLowerCase()) ?? tag);
        }
        return [...seen.values()];
    }),
);
const properties = v.pipe(
    v.array(v.object({ key: v.pipe(v.string(), v.trim(), v.maxLength(100)), value: v.string() })),
    v.transform((list) => list.filter((p) => p.key !== "")),
);

/** Everything a note's editor form sends. */
export const noteFields = v.object({
    title,
    body: v.pipe(v.string(), v.maxLength(500_000)),
    parentId: v.nullable(noteId),
    tags,
    properties,
    visibility: v.picklist(VISIBILITIES),
    /** The readers a `shared` note is shared with; ignored for other visibilities. */
    sharedWith: v.array(v.pipe(v.number(), v.integer())),
});
export type NoteFields = v.InferOutput<typeof noteFields>;

const conflict = (title: string) => new RpcError("CONFLICT", `A note called "${title}" already exists in this space`);
const notFound = (id: Ulid) => new RpcError("NOT_FOUND", `No note ${id}`);

/**
 * Why `viewer` may not change note `id`: FORBIDDEN when they can read it (a reader), else
 * NOT_FOUND, so a note they cannot see stays the same as one that does not exist.
 */
async function refusal(db: SQL, viewer: SessionUser, id: Ulid): Promise<RpcError> {
    const [visible] = await db<{ id: Ulid }[]>`select id from notes where id = ${id} and ${notesVisibleTo(db, viewer)}`;
    return visible
        ? new RpcError("FORBIDDEN", "Only the space's owner and editors can change its notes")
        : notFound(id);
}

/** 23505: a unique violation, here notes_title_key. */
function isDuplicateTitle(error: unknown): boolean {
    return error instanceof SQL.PostgresError && error.errno === "23505";
}

/**
 * Where each [[link]] of `body` goes for this caller: a note they can see, else (for
 * editors) the page that creates it, else plain text.
 */
export async function linkResolver(
    db: SQL,
    viewer: SessionUser,
    spaceId: Ulid,
    body: string,
    editor: boolean,
): Promise<(title: string) => LinkTarget | null> {
    const titles = linkedTitles(body).map((t) => t.toLowerCase());
    const found = new Map<string, Ulid>();
    if (titles.length > 0) {
        const rows = await db<{ id: Ulid; key: string }[]>`
            select id, lower(title) as key from notes
            where space_id = ${spaceId} and lower(title) = any(${titles}) and ${notesVisibleTo(db, viewer)}`;
        for (const row of rows) {
            found.set(row.key, row.id);
        }
    }
    return (linked) => {
        const id = found.get(linked.toLowerCase());
        if (id !== undefined) {
            return { href: `/spaces/${spaceId}/notes/${id}`, missing: false };
        }
        // Editors see every note, so this one does not exist yet.
        return editor ? { href: `/spaces/${spaceId}/new?title=${encodeURIComponent(linked)}`, missing: true } : null;
    };
}

/** Replaces a note's links and shares to match what was just saved. */
async function saveLinksAndShares(tx: SQL, id: Ulid, spaceId: Ulid, fields: NoteFields): Promise<void> {
    await tx`delete from note_links where from_id = ${id}`;
    const titles = [...new Set(linkedTitles(fields.body).map((t) => t.toLowerCase()))];
    if (titles.length > 0) {
        await tx`insert into note_links (from_id, to_title) select ${id}, unnest(${titles}::text[])`;
    }
    await tx`delete from note_shares where note_id = ${id}`;
    if (fields.visibility === "shared" && fields.sharedWith.length > 0) {
        // Only the space's members can be shared with.
        await tx`
            insert into note_shares (note_id, user_id)
            select ${id}, user_id from space_members
            where space_id = ${spaceId} and user_id = any(${fields.sharedWith})`;
    }
}

/** A parent must be a note of the same space, and not the note itself or one of its descendants. */
async function checkParent(tx: SQL, spaceId: Ulid, parentId: Ulid | null, id: Ulid | null): Promise<void> {
    if (parentId === null) {
        return;
    }
    const [parent] = await tx<{ id: Ulid }[]>`select id from notes where id = ${parentId} and space_id = ${spaceId}`;
    if (!parent) {
        throw new RpcError("INVALID_INPUT", `No note ${parentId} in this space to put it under`);
    }
    if (id === null) {
        return;
    }
    const [loop] = await tx<{ id: Ulid }[]>`
        with recursive below as (
            select id from notes where id = ${id}
            union all
            select n.id from notes n join below b on n.parent_id = b.id
        )
        select id from below where id = ${parentId}`;
    if (loop) {
        throw new RpcError("INVALID_INPUT", "A note cannot go under itself or one of its own notes");
    }
}

const SUMMARY_COLUMNS = (db: SQL) =>
    db`notes.id, notes.parent_id as "parentId", notes.title, notes.tags, notes.visibility, notes.updated_at as "updatedAt",
        notes.pinned_at as "pinnedAt"`;

export const notes = {
    /** Every note of a space the caller may read, by title: the tree, tags and search build on it. */
    async tree(db: SQL, viewer: SessionUser, spaceId: Ulid): Promise<NoteSummary[]> {
        await requireRole(db, spaceId, viewer);
        return await db<NoteSummary[]>`
            select ${SUMMARY_COLUMNS(db)} from notes
            where notes.space_id = ${spaceId} and ${notesVisibleTo(db, viewer)}
            order by lower(notes.title)`;
    },

    async get(db: SQL, viewer: SessionUser, id: Ulid): Promise<NoteDetail> {
        const [note] = await db<(NoteSummary & { spaceId: Ulid; body: string; properties: Property[] })[]>`
            select ${SUMMARY_COLUMNS(db)}, notes.space_id as "spaceId", notes.body, notes.properties
            from notes where notes.id = ${id} and ${notesVisibleTo(db, viewer)}`;
        if (!note) {
            throw notFound(id);
        }
        const role = await spaceRole(db, note.spaceId, viewer);
        const editor = role !== null && canEdit(role);
        const visible = notesVisibleTo(db, viewer);

        const [ancestors, children, backlinks, resolve, sharedWith] = await Promise.all([
            db<NoteRef[]>`
                with recursive chain as (
                    select parent_id as id, 1 as depth from notes where id = ${id}
                    union all
                    select n.parent_id, c.depth + 1 from notes n join chain c on n.id = c.id
                    where c.depth < 100
                )
                select notes.id, notes.title from chain join notes on notes.id = chain.id
                where ${visible} order by chain.depth desc`,
            db<NoteRef[]>`
                select notes.id, notes.title from notes
                where notes.parent_id = ${id} and ${visible} order by lower(notes.title)`,
            db<NoteRef[]>`
                select notes.id, notes.title from note_links l join notes on notes.id = l.from_id
                where notes.space_id = ${note.spaceId} and l.to_title = lower(${note.title})
                    and notes.id <> ${id} and ${visible}
                order by lower(notes.title)`,
            linkResolver(db, viewer, note.spaceId, note.body, editor),
            editor
                ? db<{ userId: number; username: string }[]>`
                    select u.id as "userId", u.username from note_shares s join users u on u.id = s.user_id
                    where s.note_id = ${id} order by lower(u.username)`
                : Promise.resolve(null),
        ]);

        return {
            ...note,
            createdAt: ulidTime(note.id),
            html: renderMarkdown(note.body, resolve),
            ancestors,
            children,
            backlinks,
            canEdit: editor,
            body: editor ? note.body : null,
            sharedWith,
        };
    },

    async create(
        db: SQL,
        viewer: SessionUser,
        spaceId: Ulid,
        fields: NoteFields,
    ): Promise<NoteRef & { spaceId: Ulid }> {
        await requireRole(db, spaceId, viewer, ["owner", "editor"]);
        try {
            return await db.begin(async (tx) => {
                await checkParent(tx, spaceId, fields.parentId, null);
                const [note] = await tx<NoteRef[]>`
                    insert into notes (id, space_id, parent_id, title, body, tags, properties, visibility)
                    values (${ulid()}, ${spaceId}, ${fields.parentId}, ${fields.title}, ${fields.body}, ${fields.tags},
                        ${fields.properties}, ${fields.visibility})
                    returning id, title`;
                if (!note) {
                    throw new RpcError("INTERNAL", "The insert returned no row");
                }
                await saveLinksAndShares(tx, note.id, spaceId, fields);
                return { ...note, spaceId };
            });
        } catch (error) {
            throw isDuplicateTitle(error) ? conflict(fields.title) : error;
        }
    },

    async update(db: SQL, viewer: SessionUser, id: Ulid, fields: NoteFields): Promise<NoteRef & { spaceId: Ulid }> {
        try {
            return await db.begin(async (tx) => {
                const [current] = await tx<{ spaceId: Ulid }[]>`
                    select space_id as "spaceId" from notes where id = ${id} and ${notesEditableBy(tx, viewer)}
                    for update`;
                if (!current) {
                    throw await refusal(tx, viewer, id);
                }
                await checkParent(tx, current.spaceId, fields.parentId, id);
                const [note] = await tx<NoteRef[]>`
                    update notes set parent_id = ${fields.parentId}, title = ${fields.title}, body = ${fields.body},
                        tags = ${fields.tags}, properties = ${fields.properties}, visibility = ${fields.visibility},
                        updated_at = now()
                    where id = ${id}
                    returning id, title`;
                if (!note) {
                    throw notFound(id);
                }
                await saveLinksAndShares(tx, id, current.spaceId, fields);
                return { ...note, spaceId: current.spaceId };
            });
        } catch (error) {
            throw isDuplicateTitle(error) ? conflict(fields.title) : error;
        }
    },

    /** Deletes a note; its children move up to the top of the space. */
    async remove(db: SQL, viewer: SessionUser, id: Ulid): Promise<{ spaceId: Ulid }> {
        const [deleted] = await db<{ spaceId: Ulid }[]>`
            delete from notes where id = ${id} and ${notesEditableBy(db, viewer)}
            returning space_id as "spaceId"`;
        if (!deleted) {
            throw await refusal(db, viewer, id);
        }
        return deleted;
    },

    /**
     * Pins a note to its space's front page, or takes it off (owner and editors). Pinning a
     * pinned note keeps its place; neither counts as a change to the note.
     */
    async pin(db: SQL, viewer: SessionUser, id: Ulid, pinned: boolean): Promise<{ spaceId: Ulid }> {
        const [changed] = await db<{ spaceId: Ulid }[]>`
            update notes set pinned_at = case when ${pinned} then coalesce(pinned_at, now()) end
            where id = ${id} and ${notesEditableBy(db, viewer)}
            returning space_id as "spaceId"`;
        if (!changed) {
            throw await refusal(db, viewer, id);
        }
        return changed;
    },

    /** A body rendered as it would be saved, for the editor's preview (owner and editors). */
    async preview(db: SQL, viewer: SessionUser, spaceId: Ulid, body: string): Promise<string> {
        await requireRole(db, spaceId, viewer, ["owner", "editor"]);
        return renderMarkdown(body, await linkResolver(db, viewer, spaceId, body, true));
    },

    /** Notes whose title or body contains `text` (ignoring case), titles first. */
    async search(db: SQL, viewer: SessionUser, spaceId: Ulid, text: string): Promise<NoteRef[]> {
        await requireRole(db, spaceId, viewer);
        const pattern = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        return await db<NoteRef[]>`
            select notes.id, notes.title from notes
            where notes.space_id = ${spaceId} and ${notesVisibleTo(db, viewer)}
                and (notes.title ilike ${pattern} or notes.body ilike ${pattern})
            order by notes.title ilike ${pattern} desc, lower(notes.title)
            limit 50`;
    },
};
