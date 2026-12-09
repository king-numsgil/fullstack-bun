// The notes a query sees: those of one space the reader may read (notesVisibleTo), as
// QueryNotes. One query costs this one read; everything after it runs in memory. A note's
// body comes only when it has a ```vars block, whose definitions are parsed here.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { noteVars } from "@/app/markdown/query.ts";
import { notesVisibleTo } from "../policies.ts";
import { ulidTime, type Ulid } from "../ulid.ts";
import type { QueryNote } from "./fields.ts";

/** A body that may hold a ```vars block (findBlocks decides): a fence of three or more, then `vars`. */
const MAY_HAVE_VARS = "(```|~~~)[ \\t]*vars";

export async function loadQueryNotes(db: SQL, viewer: SessionUser, spaceId: Ulid): Promise<QueryNote[]> {
    const rows = await db<
        (Omit<QueryNote, "created" | "updated" | "href" | "vars"> & { updatedAt: Date; varsBody: string | null })[]
    >`
        select notes.id, notes.title, notes.tags, notes.properties, notes.parent_id as "parentId",
            notes.updated_at as "updatedAt", f.url as "portraitUrl", u.username as owner,
            case when notes.body ~* ${MAY_HAVE_VARS} then notes.body end as "varsBody"
        from notes left join files f on f.id = notes.portrait_id left join users u on u.id = notes.created_by
        where notes.space_id = ${spaceId} and ${notesVisibleTo(db, viewer)}`;
    return rows.map(({ updatedAt, varsBody, ...row }) => {
        const vars = varsBody === null ? null : noteVars(varsBody).definitions;
        return {
            ...row,
            created: ulidTime(row.id).toISOString(),
            updated: updatedAt.toISOString(),
            href: `/spaces/${spaceId}/notes/${row.id}`,
            ...(vars && vars.size > 0 ? { vars } : {}),
        };
    });
}
