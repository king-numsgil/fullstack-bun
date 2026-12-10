// Notes: reading them (always through notesVisibleTo), writing them (owner and editors),
// and keeping note_links and note_shares in step with each save.
import { SQL } from "bun";
import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import type { SessionUser } from "@numsgil/framework/server";
import { hideLinks, linkedTitles, renameLinks, renderMarkdown, type LinkTarget } from "./markdown.ts";
import { propertyNameProblem, varsBlocks, varsProblems } from "@/app/markdown/query.ts";
import { mergeProperties } from "@/app/markdown/compute/controls.ts";
import { controlledBy, type QuerySelf } from "@/app/markdown/compute/outcomes.ts";
import { loadRenderData } from "./render.ts";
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
import { recordVersion } from "./versions.ts";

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
    /** The picture at the top of its rail (a public file), or null. */
    portrait: { id: Ulid; url: string; name: string } | null;
    /** For editors only, null for readers: the Markdown, and who a `shared` note is shared with. */
    body: string | null;
    sharedWith: { userId: number; username: string }[] | null;
    /** Its latest version: the editor sends it back when saving, to catch someone else's save in between. */
    version: number;
}

/** A note's own fields, as the filesystem tools read and write them. */
export interface NoteSource {
    id: Ulid;
    spaceId: Ulid;
    title: string;
    parentId: Ulid | null;
    /** For readers, links to notes they cannot see are plain text (see `hideLinks`). */
    body: string;
    tags: string[];
    properties: Property[];
    visibility: Visibility;
    portraitId: Ulid | null;
    version: number;
    canEdit: boolean;
    /** Who a `shared` note is shared with; empty for readers. */
    sharedWith: number[];
}

/** How a save happens: against which version (catching saves in between), and why. */
export interface UpdateOptions {
    /** The version the change was made from; another save since then is a CONFLICT. Left out: no check. */
    baseVersion?: number;
    reason?: "save" | "restore";
}

/** Refused saves over a newer version say this (title clashes are CONFLICT too, with their own message). */
export const STALE_VERSION = "This note was changed by someone else since you opened it";

// Input schemas, shared by the procedures.

export const noteId = ulidSchema;
const title = z
    .string()
    .trim()
    .min(1)
    .max(200)
    // [ ] | # would break [[links]] to the note, : is for links to the rules ([[spell:Fireball]]),
    // / and \ would break its path as a file (the MCP tools).
    .regex(/^[^[\]|#:/\\]*$/, "A title cannot contain [ ] | # : / or \\");
const tags = z.array(z.string().trim().max(60)).transform((list) => {
    const seen = new Map<string, string>();
    for (const tag of list.map((t) => t.replace(/^#+/, "").trim()).filter((t) => t !== "")) {
        seen.set(tag.toLowerCase(), seen.get(tag.toLowerCase()) ?? tag);
    }
    return [...seen.values()];
});
// A property without a name is dropped; one whose name is not letters and digits refused.
const properties = z
    .array(z.object({ key: z.string().trim().max(100), value: z.string() }))
    .superRefine((list, ctx) => {
        for (const property of list) {
            const problem = property.key === "" ? null : propertyNameProblem(property.key);
            if (problem !== null) ctx.addIssue({ code: "custom", message: problem });
        }
    })
    .transform((list) => list.filter((p) => p.key !== ""));

/**
 * Everything a note's editor form sends. Its ```vars blocks must read (app/markdown/query/vars.ts):
 * no mistakes, no name that is also a property's, no call to a function the note lacks.
 */
export const noteFields = z
    .object({
        title,
        body: z.string().max(500_000),
        parentId: noteId.nullable(),
        tags,
        properties,
        visibility: z.enum(VISIBILITIES),
        /** The readers a `shared` note is shared with; ignored for other visibilities. */
        sharedWith: z.array(z.number().int()),
        /** An image uploaded into the same space (`files`); left out means none. */
        portraitId: ulidSchema.nullable().default(null),
    })
    .superRefine((fields, ctx) => {
        const names = fields.properties.map((property) => property.key);
        for (const problem of varsProblems(fields.body, names)) {
            ctx.addIssue({ code: "custom", message: problem, path: ["body"] });
        }
    });
export type NoteFields = z.output<typeof noteFields>;

const conflict = (title: string) => new RpcError("CONFLICT", `A note called "${title}" already exists in this space`);
const notFound = (id: Ulid) => new RpcError("NOT_FOUND", `No note ${id}`);

/**
 * Why `viewer` may not change note `id`: FORBIDDEN when they can read it (a reader), else
 * NOT_FOUND, so a note they cannot see stays the same as one that does not exist.
 */
export async function refusal(db: SQL, viewer: SessionUser, id: Ulid): Promise<RpcError> {
    const [visible] = await db<{ id: Ulid }[]>`select id from notes where id = ${id} and ${notesVisibleTo(db, viewer)}`;
    return visible
        ? new RpcError("FORBIDDEN", "Only the space's owner and editors can change its notes")
        : notFound(id);
}

/** 23505: a unique violation, here notes_title_key. */
export function isDuplicateTitle(error: unknown): boolean {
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
        return editor
            ? { href: `/spaces/${spaceId}/edit/new?title=${encodeURIComponent(linked)}`, missing: true }
            : null;
    };
}

/**
 * Replaces a note's links and shares, and its `vars` (each ```vars block's content), to match
 * what was just saved (or restored from the trash).
 */
export async function saveLinksAndShares(
    tx: SQL,
    id: Ulid,
    spaceId: Ulid,
    fields: Pick<NoteFields, "body" | "visibility" | "sharedWith">,
): Promise<void> {
    const vars = varsBlocks(fields.body).map((block) => block.content);
    await tx`update notes set vars = ${vars}::text[] where id = ${id}`;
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

/**
 * After a note went from `from` to `to`: every [[link]] to `from` in the space (its notes,
 * the renamed one included, and the space's description) now says `to`, so no link is left
 * dangling. Not an edit of those notes (their dates stay), but a version of each: someone
 * editing one of them meanwhile gets a conflict rather than putting the old link back.
 */
async function followRename(tx: SQL, spaceId: Ulid, from: string, to: string, by: number): Promise<void> {
    const linking = await tx<{ id: Ulid; body: string }[]>`
        select n.id, n.body from notes n join note_links l on l.from_id = n.id
        where n.space_id = ${spaceId} and l.to_title = lower(${from})`;
    for (const note of linking) {
        const body = renameLinks(note.body, from, to);
        if (body === note.body) {
            continue;
        }
        await tx`update notes set body = ${body}, version = version + 1 where id = ${note.id}`;
        await recordVersion(tx, note.id, "rename", by);
        await tx`delete from note_links where from_id = ${note.id} and to_title = lower(${from})`;
        await tx`insert into note_links (from_id, to_title) values (${note.id}, lower(${to})) on conflict do nothing`;
    }
    const [space] = await tx<{ description: string }[]>`select description from spaces where id = ${spaceId}`;
    if (space) {
        const description = renameLinks(space.description, from, to);
        if (description !== space.description) {
            await tx`update spaces set description = ${description} where id = ${spaceId}`;
        }
    }
}

/** A portrait must be an image uploaded into the same space. */
async function checkPortrait(tx: SQL, spaceId: Ulid, fileId: Ulid | null): Promise<void> {
    if (fileId === null) {
        return;
    }
    const [file] = await tx<{ id: Ulid }[]>`
        select id from files where id = ${fileId} and space_id = ${spaceId} and type like 'image/%'`;
    if (!file) {
        throw new RpcError("INVALID_INPUT", `No image ${fileId} in this space`);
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
        const [row] = await db<
            (NoteSummary & {
                spaceId: Ulid;
                body: string;
                properties: Property[];
                portraitId: Ulid | null;
                portraitUrl: string | null;
                portraitName: string | null;
                version: number;
            })[]
        >`
            select ${SUMMARY_COLUMNS(db)}, notes.space_id as "spaceId", notes.body, notes.properties, notes.version,
                f.id as "portraitId", f.url as "portraitUrl", f.name as "portraitName"
            from notes left join files f on f.id = notes.portrait_id
            where notes.id = ${id} and ${notesVisibleTo(db, viewer)}`;
        if (!row) {
            throw notFound(id);
        }
        const { portraitId, portraitUrl, portraitName, ...note } = row;
        const portrait =
            portraitId !== null && portraitUrl !== null
                ? { id: portraitId, url: portraitUrl, name: portraitName ?? "" }
                : null;
        const role = await spaceRole(db, note.spaceId, viewer);
        const editor = role !== null && canEdit(role);
        const visible = notesVisibleTo(db, viewer);

        const [ancestors, children, backlinks, resolve, sharedWith, data] = await Promise.all([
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
            loadRenderData(db, viewer, note.spaceId, { id }, note.body),
        ]);

        return {
            ...note,
            createdAt: ulidTime(note.id),
            html: renderMarkdown(note.body, resolve, data),
            ancestors,
            children,
            backlinks,
            canEdit: editor,
            portrait,
            body: editor ? note.body : null,
            sharedWith,
        };
    },

    /**
     * A note's own fields, its Markdown included, for the filesystem tools. Readers get the
     * Markdown too, with links to notes they cannot see as plain text: what the rendered page
     * shows them, as source.
     */
    async source(db: SQL, viewer: SessionUser, id: Ulid): Promise<NoteSource> {
        const [row] = await db<Omit<NoteSource, "canEdit" | "sharedWith">[]>`
            select notes.id, notes.space_id as "spaceId", notes.title, notes.parent_id as "parentId", notes.body,
                notes.tags, notes.properties, notes.visibility, notes.portrait_id as "portraitId", notes.version
            from notes where notes.id = ${id} and ${notesVisibleTo(db, viewer)}`;
        if (!row) {
            throw notFound(id);
        }
        const role = await spaceRole(db, row.spaceId, viewer);
        const editor = role !== null && canEdit(role);
        if (!editor) {
            const resolve = await linkResolver(db, viewer, row.spaceId, row.body, false);
            return {
                ...row,
                body: hideLinks(row.body, (title) => resolve(title) !== null),
                canEdit: false,
                sharedWith: [],
            };
        }
        const shares = await db<
            { userId: number }[]
        >`select user_id as "userId" from note_shares where note_id = ${id}`;
        return { ...row, canEdit: true, sharedWith: shares.map((share) => share.userId) };
    },

    async create(
        db: SQL,
        viewer: SessionUser,
        spaceId: Ulid,
        fields: NoteFields,
    ): Promise<NoteRef & { spaceId: Ulid; version: number }> {
        await requireRole(db, spaceId, viewer, ["owner", "editor"]);
        try {
            return await db.begin(async (tx) => {
                await checkParent(tx, spaceId, fields.parentId, null);
                await checkPortrait(tx, spaceId, fields.portraitId);
                const [note] = await tx<(NoteRef & { version: number })[]>`
                    insert into notes (id, space_id, parent_id, title, body, tags, properties, visibility, portrait_id,
                        created_by)
                    values (${ulid()}, ${spaceId}, ${fields.parentId}, ${fields.title}, ${fields.body}, ${fields.tags},
                        ${fields.properties}, ${fields.visibility}, ${fields.portraitId}, ${viewer.id})
                    returning id, title, version`;
                if (!note) {
                    throw new RpcError("INTERNAL", "The insert returned no row");
                }
                await saveLinksAndShares(tx, note.id, spaceId, fields);
                await recordVersion(tx, note.id, "create", viewer.id);
                return { ...note, spaceId };
            });
        } catch (error) {
            throw isDuplicateTitle(error) ? conflict(fields.title) : error;
        }
    },

    /**
     * Saves a note (owner and editors) as a new version. With `baseVersion`, refuses with
     * CONFLICT (STALE_VERSION) when the note moved past it: someone else saved meanwhile.
     */
    async update(
        db: SQL,
        viewer: SessionUser,
        id: Ulid,
        fields: NoteFields,
        options: UpdateOptions = {},
    ): Promise<NoteRef & { spaceId: Ulid; version: number }> {
        try {
            return await db.begin(async (tx) => {
                const [current] = await tx<{ spaceId: Ulid; title: string; version: number }[]>`
                    select space_id as "spaceId", title, version from notes
                    where id = ${id} and ${notesEditableBy(tx, viewer)}
                    for update`;
                if (!current) {
                    throw await refusal(tx, viewer, id);
                }
                if (options.baseVersion !== undefined && options.baseVersion !== current.version) {
                    throw new RpcError("CONFLICT", STALE_VERSION);
                }
                await checkParent(tx, current.spaceId, fields.parentId, id);
                await checkPortrait(tx, current.spaceId, fields.portraitId);
                const [note] = await tx<(NoteRef & { version: number })[]>`
                    update notes set parent_id = ${fields.parentId}, title = ${fields.title}, body = ${fields.body},
                        tags = ${fields.tags}, properties = ${fields.properties}, visibility = ${fields.visibility},
                        portrait_id = ${fields.portraitId}, updated_at = now(), version = version + 1
                    where id = ${id}
                    returning id, title, version`;
                if (!note) {
                    throw notFound(id);
                }
                await saveLinksAndShares(tx, id, current.spaceId, fields);
                await recordVersion(tx, id, options.reason ?? "save", viewer.id);
                if (current.title.toLowerCase() !== fields.title.toLowerCase()) {
                    await followRename(tx, current.spaceId, current.title, fields.title, viewer.id);
                }
                const [after] = await tx<{ version: number }[]>`select version from notes where id = ${id}`;
                return { ...note, version: after?.version ?? note.version, spaceId: current.spaceId };
            });
        } catch (error) {
            throw isDuplicateTitle(error) ? conflict(fields.title) : error;
        }
    },

    /**
     * Sets properties of one note from its page's controls (owner and editors), as a new
     * version: only properties a ```controls block of its body sets (INVALID_INPUT for any
     * other), each replacing the property of that name or added at the end. CONFLICT
     * (STALE_VERSION) when the note moved past `baseVersion`.
     */
    async setProperties(
        db: SQL,
        viewer: SessionUser,
        id: Ulid,
        values: readonly Property[],
        baseVersion: number,
    ): Promise<{ spaceId: Ulid; version: number }> {
        return await db.begin(async (tx) => {
            const [current] = await tx<{ spaceId: Ulid; body: string; properties: Property[]; version: number }[]>`
                select space_id as "spaceId", body, properties, version from notes
                where id = ${id} and ${notesEditableBy(tx, viewer)}
                for update`;
            if (!current) {
                throw await refusal(tx, viewer, id);
            }
            if (baseVersion !== current.version) {
                throw new RpcError("CONFLICT", STALE_VERSION);
            }
            const controlled = controlledBy(current.body);
            for (const { key } of values) {
                if (!controlled.has(key.toLowerCase())) {
                    throw new RpcError("INVALID_INPUT", `No control in this note sets ${key}`);
                }
            }
            const merged = mergeProperties(current.properties, new Map(values.map((p) => [p.key, p.value])));
            const [after] = await tx<{ version: number }[]>`
                update notes set properties = ${merged}, updated_at = now(), version = version + 1
                where id = ${id} returning version`;
            await recordVersion(tx, id, "save", viewer.id);
            return { spaceId: current.spaceId, version: after?.version ?? current.version + 1 };
        });
    },

    /**
     * Moves a note to the trash (server/trash.ts): it is gone from the space, its children
     * move up to the top (the trash remembers them, for restoring), and it can be restored for
     * 30 days (its history is kept).
     */
    async remove(db: SQL, viewer: SessionUser, id: Ulid): Promise<{ spaceId: Ulid }> {
        return await db.begin(async (tx) => {
            const [note] = await tx<{ spaceId: Ulid; title: string }[]>`
                select space_id as "spaceId", title from notes where id = ${id} and ${notesEditableBy(tx, viewer)}
                for update`;
            if (!note) {
                throw await refusal(tx, viewer, id);
            }
            await tx`
                insert into note_trash (note_id, space_id, title, shared_with, deleted_by, created_by, children)
                values (${id}, ${note.spaceId}, ${note.title},
                    coalesce((select array_agg(user_id) from note_shares where note_id = ${id}), '{}'), ${viewer.id},
                    (select created_by from notes where id = ${id}),
                    coalesce((select array_agg(c.id) from notes c where c.parent_id = ${id}), '{}'))
                on conflict (note_id) do update set deleted_at = now(), deleted_by = excluded.deleted_by,
                    created_by = excluded.created_by, children = excluded.children`;
            await tx`delete from notes where id = ${id}`;
            return { spaceId: note.spaceId };
        });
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

    /**
     * A body rendered as it would be saved, for the editor's preview (owner and editors).
     * `self`: the note being edited (id null for a new one), which its own queries leave out,
     * with the form's title, tags and properties, which they read as `this`.
     */
    async preview(db: SQL, viewer: SessionUser, spaceId: Ulid, body: string, self: QuerySelf): Promise<string> {
        await requireRole(db, spaceId, viewer, ["owner", "editor"]);
        const [resolve, data] = await Promise.all([
            linkResolver(db, viewer, spaceId, body, true),
            loadRenderData(db, viewer, spaceId, self, body),
        ]);
        return renderMarkdown(body, resolve, data);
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
