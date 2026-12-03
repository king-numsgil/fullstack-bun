// Running the ```query blocks of a body before it renders (rendering is synchronous, as
// links are looked up first). Queries see the notes of the body's space the reader may
// read (notesVisibleTo), and never the note they are in.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { findBlocks } from "@/app/markdown/blocks.ts";
import { parseQuery, QueryError, type Query } from "@/app/markdown/query.ts";
import { notesVisibleTo } from "../policies.ts";
import { ulidTime, type Ulid } from "../ulid.ts";
import { select, type QueryNote } from "./evaluate.ts";

/** What a query block shows: its notes, or what is wrong with it. */
export type QueryOutcome =
    { ok: true; query: Query; notes: QueryNote[]; byId: ReadonlyMap<Ulid, QueryNote> } | { ok: false; error: string };

/** Outcomes by the block's source text. */
export type QueryResults = ReadonlyMap<string, QueryOutcome>;

const QUERY_FENCE: ReadonlySet<string> = new Set(["query"]);

/** The source of every query block in `body`, inside other blocks too. */
export function querySources(body: string, depth = 0): string[] {
    if (depth > 8) return [];
    return findBlocks(body, QUERY_FENCE).flatMap((block) =>
        block.kind === "fence" ? [block.content] : querySources(block.content, depth + 1),
    );
}

/** Runs the queries in `body` for `viewer`, in `spaceId`; `selfId` is the note they are in, if any. */
export async function runQueries(
    db: SQL,
    viewer: SessionUser,
    spaceId: Ulid,
    selfId: Ulid | null,
    body: string,
): Promise<QueryResults> {
    const sources = [...new Set(querySources(body))];
    const results = new Map<string, QueryOutcome>();
    if (sources.length === 0) return results;

    const rows = await db<(Omit<QueryNote, "created" | "updated" | "href"> & { updatedAt: Date })[]>`
        select notes.id, notes.title, notes.tags, notes.properties, notes.parent_id as "parentId",
            notes.updated_at as "updatedAt", f.url as "portraitUrl", u.username as owner
        from notes left join files f on f.id = notes.portrait_id left join users u on u.id = notes.created_by
        where notes.space_id = ${spaceId} and ${notesVisibleTo(db, viewer)}`;
    const notes: QueryNote[] = rows.map(({ updatedAt, ...row }) => ({
        ...row,
        created: ulidTime(row.id).toISOString(),
        updated: updatedAt.toISOString(),
        href: `/spaces/${spaceId}/notes/${row.id}`,
    }));
    const byId = new Map(notes.map((note) => [note.id, note]));

    for (const source of sources) {
        try {
            const query = parseQuery(source);
            results.set(source, { ok: true, query, notes: select(query, notes, selfId), byId });
        } catch (error) {
            if (!(error instanceof QueryError)) throw error;
            results.set(source, { ok: false, error: error.message });
        }
    }
    return results;
}
