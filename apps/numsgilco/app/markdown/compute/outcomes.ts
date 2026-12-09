// What a body computes, from the notes it may see: its ```query blocks, its `= values`, and its
// computed constructs (```vars, and the others in COMPUTED), all over one context, so a value
// is computed once per page. Shared: the server computes a page before rendering it
// (server/query/run.ts loads the notes), and the browser will recompute one with the same code.
import { findBlocks } from "../blocks.ts";
import { inlineValueSources } from "../inline-values.ts";
import { noteVars, parseExpression, parseQuery, parseVars, QueryError, signature } from "../query.ts";
import { controlledProperties, evaluateControls, type ControlsOutcome } from "./controls.ts";
import { definedValue, evaluateInNote, execute, noticesOf, type QueryContext, type QueryResult } from "./evaluate.ts";
import { evaluateMeters, type MeterOutcome } from "./meter.ts";
import type { Property, QueryNote } from "./note.ts";
import { evaluatePlot, type PlotOutcome } from "./plot.ts";
import { toText } from "./values.ts";

/** What a query gives: its rows, or what is wrong with it. */
export type QueryOutcome = { ok: true; result: QueryResult } | { ok: false; error: string };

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

/** What a computed construct gives, by its fence's name. */
export type BlockOutcome =
    | { kind: "vars"; outcome: VarsOutcome }
    | { kind: "meter"; outcome: MeterOutcome }
    | { kind: "plot"; outcome: PlotOutcome }
    | { kind: "controls"; outcome: ControlsOutcome };

/** The computed constructs: a fence's name, and how its content computes in a context. */
const COMPUTED: { [Name in BlockOutcome["kind"]]: (content: string, context: QueryContext) => BlockOutcome } = {
    vars: (content, context) => ({ kind: "vars", outcome: evaluateVars(content, context) }),
    meter: (content, context) => ({ kind: "meter", outcome: evaluateMeters(content, context) }),
    plot: (content, context) => ({ kind: "plot", outcome: evaluatePlot(content, context) }),
    controls: (content, context) => ({ kind: "controls", outcome: evaluateControls(content, context) }),
};

/** A computed construct's outcome, by its fence's name; null for a name that is not one. */
export function computeBlock(name: string, content: string, context: QueryContext): BlockOutcome | null {
    return Object.hasOwn(COMPUTED, name) ? COMPUTED[name as BlockOutcome["kind"]](content, context) : null;
}

/** The fences that compute: ```query and the constructs in COMPUTED. */
export const COMPUTED_FENCES: ReadonlySet<string> = new Set(["query", ...Object.keys(COMPUTED)]);

/** How a computed block is found again when it renders: its fence's name and its content. */
export const blockKey = (name: string, content: string) => `${name}\n${content}`;

/** Everything a body computes, by source: queries and `= values` by their text, constructs by `blockKey`. */
export interface BodyOutcomes {
    queries: ReadonlyMap<string, QueryOutcome>;
    inline: ReadonlyMap<string, ValueOutcome>;
    blocks: ReadonlyMap<string, BlockOutcome>;
    /** Calls into other notes that missed (`noticesOf`); nothing shows them on the page. */
    notices: string[];
    /**
     * The titles of the notes it was computed over (lowercase): those its reader may see. A
     * page's browser gets the source of a computed part only when every note it names is one
     * of them (server/markdown.ts), so a source never shows a hidden note's title.
     */
    titles: ReadonlySet<string>;
}

/**
 * The note a body is in, which its queries leave out and read as `this`: its id (null for a
 * note not saved yet), and its title, tags and properties when they are not the stored ones
 * (the editor's form, an old version). Its values are the body's own ```vars.
 */
export interface QuerySelf {
    id: string | null;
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

/** Every computing fence in `body` (in callouts and containers too): its name and content. */
export function computedFences(body: string, depth = 0): { name: string; content: string }[] {
    if (depth > 8) return [];
    return findBlocks(body, COMPUTED_FENCES).flatMap((block) =>
        block.kind === "fence"
            ? [{ name: block.name, content: block.content }]
            : computedFences(block.content, depth + 1),
    );
}

/** Whether `body` computes anything: a query, a `= value` or a computed construct. */
export const computesAnything = (body: string) =>
    computedFences(body).length > 0 || inlineValueSources(body).length > 0;

/** What `body` computes over `notes` (those its reader may see); `self` is the note it is, if any. */
export function computeBody(notes: readonly QueryNote[], self: QuerySelf | null, body: string): BodyOutcomes {
    const context: QueryContext = { notes, self: selfNote(notes, self, body) };
    const queries = new Map<string, QueryOutcome>();
    const inline = new Map<string, ValueOutcome>();
    const blocks = new Map<string, BlockOutcome>();
    for (const { name, content } of computedFences(body)) {
        if (name === "query") {
            if (!queries.has(content)) queries.set(content, evaluateQuery(content, context));
            continue;
        }
        const key = blockKey(name, content);
        const outcome = blocks.has(key) ? null : computeBlock(name, content, context);
        if (outcome) blocks.set(key, outcome);
    }
    for (const source of inlineValueSources(body)) inline.set(source, evaluateValue(source, context));
    const titles = new Set(notes.map((note) => note.title.toLowerCase()));
    return { queries, inline, blocks, notices: noticesOf(context), titles };
}

/** The properties the ```controls blocks of `body` set, lowercase: all a page's Save may write. */
export function controlledBy(body: string): Set<string> {
    return new Set(
        computedFences(body)
            .filter((fence) => fence.name === "controls")
            .flatMap((fence) => controlledProperties(fence.content).map((name) => name.toLowerCase())),
    );
}
