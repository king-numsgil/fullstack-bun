// `from`: which notes a query starts from, by tag and by place in the tree.
import type { Source } from "@/app/markdown/query.ts";
import type { Ulid } from "../ulid.ts";
import type { QueryNote } from "./fields.ts";
import { tagKey } from "./values.ts";

/** Whether `note` is inside the note titled `title`, at any depth. */
function isInside(note: QueryNote, title: string, byId: ReadonlyMap<Ulid, QueryNote>): boolean {
    const key = title.toLowerCase();
    let parentId = note.parentId;
    for (let depth = 0; parentId !== null && depth < 200; depth++) {
        const parent = byId.get(parentId);
        if (!parent) return false;
        if (parent.title.toLowerCase() === key) return true;
        parentId = parent.parentId;
    }
    return false;
}

export function inSource(source: Source, note: QueryNote, byId: ReadonlyMap<Ulid, QueryNote>): boolean {
    switch (source.kind) {
        case "tag": {
            // Sub-tags too, as in Dataview: #place includes #place/city.
            const wanted = tagKey(source.tag);
            return note.tags.some((tag) => tagKey(tag) === wanted || tagKey(tag).startsWith(`${wanted}/`));
        }
        case "note":
            return isInside(note, source.title, byId);
        case "not":
            return !inSource(source.source, note, byId);
        case "and":
            return inSource(source.left, note, byId) && inSource(source.right, note, byId);
        case "or":
            return inSource(source.left, note, byId) || inSource(source.right, note, byId);
    }
}
