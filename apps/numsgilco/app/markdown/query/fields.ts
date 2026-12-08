// Field names: a note's properties, and what the app knows of it under `file.`.

/**
 * A property's name: a letter, then letters and digits (`status`, `hitPoints`, `HP2`). No
 * spaces, `-` or `_`, so a name is always one word in a query and `Gold - Weight` is never
 * read as a name. Saving a note refuses any other (server/notes.ts).
 */
export const PROPERTY_NAME = /^[A-Za-z][A-Za-z0-9]*$/;

/** Why `name` cannot be a property's name, or null when it can. */
export function propertyNameProblem(name: string): string | null {
    return PROPERTY_NAME.test(name)
        ? null
        : `"${name}" cannot be a property's name: use letters and digits, starting with a letter (like hitPoints)`;
}

/**
 * The `file.` fields (what the app knows of a note), as written in the reference; Dataview's
 * names after them. Names compare by `fieldKey`. server/query/fields.ts gives each a value
 * (tests/query.test.ts keeps the two lists equal). Any other `file.` name is a mistake.
 */
export const FILE_FIELDS: readonly string[] = ["title", "tags", "createdAt", "updatedAt", "parent", "owner"];
export const DATAVIEW_FILE_FIELDS: readonly string[] = ["name", "ctime", "mtime", "cday", "mday"];

/** A field name compared: ignoring case, spaces, - and _ (`hit-points` is "Hit points"). */
export const fieldKey = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "");

/** The `file.` field's key, for a name starting with `file.`; null for a property's name. */
export function fileFieldKey(name: string): string | null {
    const match = /^\s*file\.(.*)$/i.exec(name);
    return match ? fieldKey(match[1]!) : null;
}

const KNOWN_FILE_FIELDS = new Set([...FILE_FIELDS, ...DATAVIEW_FILE_FIELDS].map(fieldKey));

/** Whether `name` (after `file.`) is one the app knows. */
export const isFileField = (name: string) => KNOWN_FILE_FIELDS.has(fieldKey(name));

/** The mistake for an unknown `file.` name. */
export const unknownFileField = (written: string) =>
    `No field "${written}": file. has ${FILE_FIELDS.map((name) => `file.${name}`).join(", ")}`;
