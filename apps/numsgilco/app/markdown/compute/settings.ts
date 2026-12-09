// The settings of a construct written as `key: value` lines (```meter, ```plot):
//
//   ```meter
//   // A comment.
//   label: Load
//   value: Gold / Weight
//   max: [[Snik]].MaxLoad
//
//   label: Health
//   value: HP
//   max: MaxHP
//   ```
//
// YAML-like, which people and models write alike, but read here rather than as YAML: the value
// is the rest of the line, so an expression needs no quotes (`[[Snik]]` would be a YAML list).
// A blank line starts another item, where a construct takes several. Keys ignore case.
import { parseExpression, QueryError, type Expression } from "../query.ts";

/** What a key's value is: an expression of the query language, text as written, or a whole number. */
export type SettingKind = "expression" | "text" | "count";

export interface SettingSpec {
    kind: SettingKind;
    required?: boolean;
}

/** A key's value: an expression and how it was written, text, or a count. */
export type Setting =
    | { kind: "expression"; expression: Expression; source: string }
    | { kind: "text"; text: string }
    | { kind: "count"; count: number };

/** One item: its keys' values (by the key's name as the spec writes it), and its first line in the block. */
export interface SettingsItem {
    line: number;
    values: ReadonlyMap<string, Setting>;
}

/** A block's items and its mistakes, each with its line in the block (from 1). */
export interface ParsedSettings {
    items: SettingsItem[];
    mistakes: string[];
}

/**
 * Reads `content` against `spec` (the keys, as they are written in the docs): one item per
 * group of lines, or one for the whole block with `single`. `what` names the construct in
 * mistakes ("a meter").
 */
export function parseSettings(
    content: string,
    spec: Readonly<Record<string, SettingSpec>>,
    what: string,
    single = false,
): ParsedSettings {
    const names = new Map(Object.keys(spec).map((name) => [name.toLowerCase(), name]));
    const known = Object.keys(spec).join(", ");
    const items: SettingsItem[] = [];
    const mistakes: string[] = [];
    let current: { line: number; values: Map<string, Setting> } | null = null;

    content.split("\n").forEach((raw, n) => {
        const line = n + 1;
        const text = raw.trim();
        if (text === "" || text.startsWith("//")) {
            if (text === "" && !single) current = null;
            return;
        }
        if (current === null) {
            current = { line, values: new Map() };
            items.push(current);
        }
        const match = /^([A-Za-z][\w]*)\s*:(.*)$/.exec(text);
        if (!match) {
            mistakes.push(`Line ${line}: Expected "name: value", found "${text}"`);
            return;
        }
        const name = names.get(match[1]!.toLowerCase());
        if (name === undefined) {
            mistakes.push(`Line ${line}: ${what} has no setting "${match[1]}" (it has ${known})`);
            return;
        }
        if (current.values.has(name)) {
            mistakes.push(`Line ${line}: ${name} is set twice`);
            return;
        }
        const value = match[2]!.trim();
        // Where the value starts on the line, for an expression's column.
        const column = raw.indexOf(value, raw.indexOf(":") + 1) + 1;
        if (value === "") {
            mistakes.push(`Line ${line}: ${name} has no value`);
            return;
        }
        const kind = spec[name]!.kind;
        if (kind === "text") {
            current.values.set(name, { kind, text: value });
        } else if (kind === "count") {
            if (!/^\d+$/.test(value)) mistakes.push(`Line ${line}: ${name} is a whole number, found "${value}"`);
            else current.values.set(name, { kind, count: Number(value) });
        } else {
            try {
                current.values.set(name, { kind, expression: parseExpression(value), source: value });
            } catch (error) {
                if (!(error instanceof QueryError)) throw error;
                mistakes.push(`Line ${line}, column ${error.column + column - 1}: ${error.detail}`);
            }
        }
    });

    for (const item of items) {
        for (const [name, setting] of Object.entries(spec)) {
            if (setting.required && !item.values.has(name)) {
                mistakes.push(`Line ${item.line}: ${what} needs ${name}`);
            }
        }
    }
    return { items, mistakes };
}

/** An item's expression for `name`, if set. */
export function expressionOf(item: SettingsItem, name: string): { expression: Expression; source: string } | null {
    const setting = item.values.get(name);
    return setting?.kind === "expression" ? setting : null;
}

/** An item's text for `name`, if set. */
export function textOf(item: SettingsItem, name: string): string | null {
    const setting = item.values.get(name);
    return setting?.kind === "text" ? setting.text : null;
}

/** An item's count for `name`, if set. */
export function countOf(item: SettingsItem, name: string): number | null {
    const setting = item.values.get(name);
    return setting?.kind === "count" ? setting.count : null;
}
