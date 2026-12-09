// Running what a body computes before it renders (rendering is synchronous, as links are
// looked up first): its ```query blocks, its `= values` and its ```vars blocks (`runBody`),
// all over one load of the space's notes and one context, so a value is computed once per page.
// `evaluateQuery` runs one query from its text, for any caller.
//
// The layers, each usable alone: parse (app/markdown/query.ts, shared), load (load.ts),
// execute (evaluate.ts: rows of cells, values), show (outputs.ts: HTML for a note).
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { findBlocks } from "@/app/markdown/blocks.ts";
import { inlineValueSources } from "@/app/markdown/inline-values.ts";
import {
    noteVars,
    parseExpression,
    parseQuery,
    parseVars,
    QueryError,
    signature,
    varsBlocks,
} from "@/app/markdown/query.ts";
import type { Property } from "../notes.ts";
import type { Ulid } from "../ulid.ts";
import { definedValue, evaluateInNote, execute, noticesOf, type QueryContext, type QueryResult } from "./evaluate.ts";
import type { QueryNote } from "./fields.ts";
import { loadQueryNotes } from "./load.ts";
import { toText } from "./values.ts";

/** What a query gives: its rows, or what is wrong with it. */
export type QueryOutcome = { ok: true; result: QueryResult } | { ok: false; error: string };

/** Outcomes by the block's source text. */
export type QueryResults = ReadonlyMap<string, QueryOutcome>;

/** What a `= value` shows: its value as text (empty when there is none), or what is wrong with it. */
export type ValueOutcome = { ok: true; text: string } | { ok: false; error: string };

/** A ```vars block as its note shows it: each definition and its value, and the block's mistakes. */
export interface VarsOutcome {
    rows: {
        /** `Speed`, or `drag(v, cd)`. */
        label: string;
        /** The expression as written. */
        formula: string;
        /** Its value as text; null for a function. */
        value: string | null;
        /** Why it could not be computed (a cycle, a limit). */
        error: string | null;
    }[];
    mistakes: string[];
}

/** What a body computes, by source: each `= value`'s expression, each ```vars block's content. */
export interface ValueResults {
    inline: ReadonlyMap<string, ValueOutcome>;
    vars: ReadonlyMap<string, VarsOutcome>;
}

/**
 * The note a body is in, which its queries leave out and read as `this`: its id (null for a
 * note not saved yet), and its title, tags and properties when they are not the stored ones
 * (the editor's form, an old version). Its values are the body's own ```vars.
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

/** Parses and computes one `= value` in the context's note. A mistake in it is an outcome, never a throw. */
export function evaluateValue(source: string, context: QueryContext): ValueOutcome {
    try {
        const computed = evaluateInNote(parseExpression(source), context);
        return computed.ok ? { ok: true, text: toText(computed.value) } : computed;
    } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        return { ok: false, error: error.message };
    }
}

/** A ```vars block's definitions with their values in the context's note, and its mistakes. */
export function evaluateVars(content: string, context: QueryContext): VarsOutcome {
    const block = parseVars(content);
    const mistakes = block.mistakes.map((mistake) => mistake.message);
    if (context.self === null) {
        return { rows: [], mistakes: ["Values and functions belong to notes: a space's description has none"] };
    }
    const own = context.self.vars;
    const rows = block.definitions.map((definition) => {
        const row = { label: signature(definition), formula: definition.source, value: null, error: null };
        if (definition.params !== null) return row;
        // The note's definition of that name: another block may have defined it first.
        const defined = own?.get(definition.key);
        if (defined && defined.source !== definition.source)
            return { ...row, error: `${definition.name} is defined twice` };
        const computed = definedValue(defined ?? definition, context);
        return computed.ok ? { ...row, value: toText(computed.value) } : { ...row, error: computed.error };
    });
    return { rows, mistakes };
}

/**
 * `this`: the stored note with what `self` changes, or a note of its own when not saved yet.
 * With `body`, its values are that body's ```vars (the editor's form, an old version), else the stored note's.
 */
export function selfNote(notes: readonly QueryNote[], self: QuerySelf | null, body?: string): QueryNote | null {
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
    const note: QueryNote = {
        ...base,
        title: self.title ?? base.title,
        tags: self.tags ?? base.tags,
        properties: self.properties ?? base.properties,
    };
    if (body === undefined) return note;
    const vars = noteVars(body).definitions;
    if (vars.size > 0) note.vars = vars;
    else delete note.vars;
    return note;
}

const QUERY_FENCE: ReadonlySet<string> = new Set(["query"]);

/** The source of every query block in `body`, inside other blocks too. */
export function querySources(body: string, depth = 0): string[] {
    if (depth > 8) return [];
    return findBlocks(body, QUERY_FENCE).flatMap((block) =>
        block.kind === "fence" ? [block.content] : querySources(block.content, depth + 1),
    );
}

/** What `body` computes, all at once: its queries, its `= values` and its ```vars blocks. */
export interface BodyResults {
    queries: QueryResults;
    values: ValueResults;
    /** Calls into other notes that missed (`noticesOf`); nothing shows them on the page. */
    notices: string[];
}

/** Runs what `body` computes for `viewer`, in `spaceId`; `self` is the note it is, if any. */
export async function runBody(
    db: SQL,
    viewer: SessionUser,
    spaceId: Ulid,
    self: QuerySelf | null,
    body: string,
): Promise<BodyResults> {
    const queries = new Map<string, QueryOutcome>();
    const inline = new Map<string, ValueOutcome>();
    const vars = new Map<string, VarsOutcome>();
    const querySet = [...new Set(querySources(body))];
    const valueSet = inlineValueSources(body);
    const varsSet = [...new Set(varsBlocks(body).map((block) => block.content))];
    let notices: string[] = [];
    if (querySet.length + valueSet.length + varsSet.length > 0) {
        const notes = await loadQueryNotes(db, viewer, spaceId);
        const context: QueryContext = { notes, self: selfNote(notes, self, body) };
        for (const source of querySet) queries.set(source, evaluateQuery(source, context));
        for (const source of valueSet) inline.set(source, evaluateValue(source, context));
        for (const content of varsSet) vars.set(content, evaluateVars(content, context));
        notices = noticesOf(context);
    }
    return { queries, values: { inline, vars }, notices };
}
