// A note as queries see it, and what its fields hold.
import { fieldKey, storedVars, type Definition } from "../query.ts";
import type { Value } from "./values.ts";

/** A property as a note stores it: written twice, a name holds a list. */
export interface Property {
    key: string;
    value: string;
}

/** A note as queries see it. Ids are the server's ULIDs. */
export interface QueryNote {
    id: string;
    title: string;
    tags: string[];
    properties: Property[];
    parentId: string | null;
    /** ISO 8601, from the id. */
    created: string;
    updated: string;
    portraitUrl: string | null;
    href: string;
    /** The username of who created it, if they still have an account. */
    owner: string | null;
    /** What its ```vars blocks define, by key (`noteVars`); left out when it has none. */
    vars?: ReadonlyMap<string, Definition>;
}

/** A note as it travels to the browser: its ```vars blocks as written (the `vars` column), not parsed. */
export type StoredNote = Omit<QueryNote, "vars"> & { varsBlocks: string[] };

/** A stored note as queries see it, its vars parsed. */
export function fromStored({ varsBlocks, ...note }: StoredNote): QueryNote {
    const vars = varsBlocks.length === 0 ? null : storedVars(varsBlocks);
    return vars && vars.size > 0 ? { ...note, vars } : note;
}

/**
 * What the app knows of a note, under `file.` (as in Dataview, whose names work too), by
 * `fieldKey` of the name after the dot: FILE_FIELDS and DATAVIEW_FILE_FIELDS
 * (app/markdown/query/fields.ts), which the parser checks. Every name without `file.` is a
 * property: a note's `Title` property is `Title`, its title `file.title`.
 */
export const BUILTINS: Record<string, (note: QueryNote, byId: ReadonlyMap<string, QueryNote>) => Value> = {
    title: (note) => note.title,
    name: (note) => note.title,
    tags: (note) => note.tags,
    createdat: (note) => note.created,
    ctime: (note) => note.created,
    cday: (note) => note.created.slice(0, 10),
    updatedat: (note) => note.updated,
    mtime: (note) => note.updated,
    mday: (note) => note.updated.slice(0, 10),
    parent: (note, byId) => (note.parentId === null ? null : (byId.get(note.parentId)?.title ?? null)),
    owner: (note) => note.owner,
};

/** Built-ins shown as days in tables and cards (they hold a time too). */
export const DAYS: ReadonlySet<string> = new Set(["createdat", "ctime", "updatedat", "mtime"]);

/** A property by name (ignoring case, spaces, - and _): its text, a list when written more than once. */
export function propertyValue(note: QueryNote, name: string): Value {
    const key = fieldKey(name);
    const values = note.properties.filter((property) => fieldKey(property.key) === key).map((p) => p.value);
    return values.length === 0 ? null : values.length === 1 ? values[0]! : values;
}
