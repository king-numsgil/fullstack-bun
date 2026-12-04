// A note as a Markdown file for the filesystem tools: YAML front matter (visibility, tags,
// and each property as a key of its own, as in Obsidian), then the body.
//
//     ---
//     visibility: private
//     tags:
//       - starter
//     Status: guide
//     ---
//     The body...
//
// A property that appears more than once is a list. `visibility` and `tags` are the note's
// own fields; every other key is a property.
import { RpcError } from "@numsgil/framework/errors";
import type { Property } from "../notes.ts";
import { VISIBILITIES, type Visibility } from "../policies.ts";

export interface FileMeta {
    /** Left out of the front matter: the note keeps its own (a new note is private). */
    visibility?: Visibility;
    tags: string[];
    properties: Property[];
}

/** The note as a file: its front matter, then its body as it is. */
export function toFile(meta: Required<FileMeta>, body: string): string {
    const head: Record<string, unknown> = { visibility: meta.visibility };
    if (meta.tags.length > 0) {
        head.tags = meta.tags;
    }
    const grouped = new Map<string, string[]>();
    for (const { key, value } of meta.properties) {
        grouped.set(key, [...(grouped.get(key) ?? []), value]);
    }
    for (const [key, values] of grouped) {
        if (!(key in head)) {
            head[key] = values.length === 1 ? values[0] : values;
        }
    }
    return `---\n${Bun.YAML.stringify(head, null, 2).trimEnd()}\n---\n${body}`;
}

/** Front matter at the very start: "---", the YAML, then "---" (or "..."), each on its own line. */
const FRONT_MATTER = /^﻿?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

const invalid = (message: string) =>
    new RpcError("INVALID_INPUT", `The front matter (the YAML between the --- lines) ${message}`);

/** A YAML value as a property's or tag's text: a scalar as written, empty for nothing. */
function text(value: unknown, key: string): string {
    if (value === null || value === undefined) {
        return "";
    }
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        return String(value);
    }
    throw invalid(`has a nested value under "${key}": values are text, or a list of texts`);
}

/**
 * A file's front matter and body. `meta` is null when the file has no front matter: the
 * note's visibility, tags and properties stay as they are.
 */
export function fromFile(content: string): { meta: FileMeta | null; body: string } {
    const match = FRONT_MATTER.exec(content);
    if (!match) {
        return { meta: null, body: content };
    }
    const body = content.slice(match[0].length);
    let parsed: unknown;
    try {
        parsed = Bun.YAML.parse(match[1] ?? "");
    } catch (error) {
        throw invalid(`is not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (parsed === null || parsed === undefined) {
        return { meta: { tags: [], properties: [] }, body };
    }
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
        throw invalid("must be key: value lines");
    }
    const meta: FileMeta = { tags: [], properties: [] };
    for (const [key, value] of Object.entries(parsed)) {
        if (key === "visibility") {
            if (value === null || value === undefined) {
                continue;
            }
            const visibility = VISIBILITIES.find((name) => name === value);
            if (!visibility) {
                throw invalid(`has visibility "${text(value, key)}": it is one of ${VISIBILITIES.join(", ")}`);
            }
            meta.visibility = visibility;
        } else if (key === "tags") {
            const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [value];
            meta.tags = list.map((tag) => text(tag, key).trim()).filter((tag) => tag !== "");
        } else {
            for (const item of Array.isArray(value) ? value : [value]) {
                meta.properties.push({ key, value: text(item, key) });
            }
        }
    }
    return { meta, body };
}
