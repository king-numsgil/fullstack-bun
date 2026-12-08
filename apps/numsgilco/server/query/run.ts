// Running queries: one from its text (`evaluateQuery`, for any caller), or every ```query
// block of a body before it renders (`runQueries`; rendering is synchronous, as links are
// looked up first). Queries see the notes of one space the reader may read (load.ts), and
// never the note they are in.
//
// The layers, each usable alone: parse (app/markdown/query.ts, shared), load (load.ts),
// execute (evaluate.ts: rows of cells), show (outputs.ts: HTML for a note).
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { findBlocks } from "@/app/markdown/blocks.ts";
import { parseQuery, QueryError } from "@/app/markdown/query.ts";
import type { Property } from "../notes.ts";
import type { Ulid } from "../ulid.ts";
import { execute, type QueryContext, type QueryResult } from "./evaluate.ts";
import type { QueryNote } from "./fields.ts";
import { loadQueryNotes } from "./load.ts";

/** What a query gives: its rows, or what is wrong with it. */
export type QueryOutcome = { ok: true; result: QueryResult } | { ok: false; error: string };

/** Outcomes by the block's source text. */
export type QueryResults = ReadonlyMap<string, QueryOutcome>;

/**
 * The note a body is in, which its queries leave out and read as `this`: its id (null for a
 * note not saved yet), and its title, tags and properties when they are not the stored ones
 * (the editor's form, an old version).
 */
export interface QuerySelf {
    id: Ulid | null;
    title?: string;
    tags?: string[];
    properties?: Property[];
}

/** Parses and runs one query. A mistake in it is an outcome, never a throw. */
export function evaluateQuery(source: string, context: QueryContext): QueryOutcome {
    try {
        return { ok: true, result: execute(parseQuery(source), context) };
    } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        return { ok: false, error: error.message };
    }
}

/** `this`: the stored note with what `self` changes, or a note of its own when not saved yet. */
export function selfNote(notes: readonly QueryNote[], self: QuerySelf | null): QueryNote | null {
    if (self === null) return null;
    const stored = self.id === null ? undefined : notes.find((note) => note.id === self.id);
    const now = new Date().toISOString();
    const base: QueryNote = stored ?? {
        id: self.id ?? "",
        title: "",
        tags: [],
        properties: [],
        parentId: null,
        created: now,
        updated: now,
        portraitUrl: null,
        href: "",
        owner: null,
    };
    return {
        ...base,
        title: self.title ?? base.title,
        tags: self.tags ?? base.tags,
        properties: self.properties ?? base.properties,
    };
}

const QUERY_FENCE: ReadonlySet<string> = new Set(["query"]);

/** The source of every query block in `body`, inside other blocks too. */
export function querySources(body: string, depth = 0): string[] {
    if (depth > 8) return [];
    return findBlocks(body, QUERY_FENCE).flatMap((block) =>
        block.kind === "fence" ? [block.content] : querySources(block.content, depth + 1),
    );
}

/** Runs the queries in `body` for `viewer`, in `spaceId`; `self` is the note they are in, if any. */
export async function runQueries(
    db: SQL,
    viewer: SessionUser,
    spaceId: Ulid,
    self: QuerySelf | null,
    body: string,
): Promise<QueryResults> {
    const sources = [...new Set(querySources(body))];
    const results = new Map<string, QueryOutcome>();
    if (sources.length === 0) return results;

    const notes = await loadQueryNotes(db, viewer, spaceId);
    const context: QueryContext = { notes, self: selfNote(notes, self) };
    for (const source of sources) results.set(source, evaluateQuery(source, context));
    return results;
}
