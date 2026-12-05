// The command palette's search: names across everything the caller may open. Spaces, notes
// and characters only for a signed-in caller (their own, or readable to them); spells and
// feats for anyone. By name only: a note's text is the space's own search.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { notesVisibleTo } from "./policies.ts";

/** At most this many results of each kind. */
const LIMIT = 6;

export interface SearchResults {
    spaces: { id: string; name: string }[];
    notes: { id: string; title: string; spaceId: string; spaceName: string }[];
    characters: { id: string; name: string; className: string; level: number }[];
    spells: { id: string; name: string; school: string | null }[];
    feats: { id: string; name: string; types: string[] }[];
}

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

/**
 * Exact names first, then names that start with the text, then the rest, shortest first:
 * "fire" finds Fireball before Delayed Blast Fireball.
 */
const ranked = (db: SQL, column: string, text: string) =>
    db`order by lower(${db(column)}) = lower(${text}) desc, ${db(column)} ilike ${`${escapeLike(text)}%`} desc,
        length(${db(column)}), ${db(column)}`;

export async function search(db: SQL, viewer: SessionUser | null, text: string): Promise<SearchResults> {
    const pattern = `%${escapeLike(text)}%`;
    const none = Promise.resolve([]);
    const [spaces, notes, characters, spells, feats] = await Promise.all([
        viewer
            ? db<SearchResults["spaces"]>`
                select spaces.id, spaces.name from spaces
                join space_members m on m.space_id = spaces.id and m.user_id = ${viewer.id}
                where spaces.name ilike ${pattern}
                ${ranked(db, "spaces.name", text)} limit ${LIMIT}`
            : none,
        viewer
            ? db<SearchResults["notes"]>`
                select notes.id, notes.title, notes.space_id as "spaceId", spaces.name as "spaceName"
                from notes join spaces on spaces.id = notes.space_id
                where notes.title ilike ${pattern} and ${notesVisibleTo(db, viewer)}
                ${ranked(db, "notes.title", text)} limit ${LIMIT}`
            : none,
        viewer
            ? db<SearchResults["characters"]>`
                select characters.id, characters.name, classes.name as "className", characters.level
                from characters join classes on classes.id = characters.class_id
                where characters.user_id = ${viewer.id} and characters.name ilike ${pattern}
                ${ranked(db, "characters.name", text)} limit ${LIMIT}`
            : none,
        db<SearchResults["spells"]>`
            select spells.id, spells.name, schools.name as school
            from spells left join schools on schools.id = spells.school_id
            where spells.name ilike ${pattern}
            ${ranked(db, "spells.name", text)} limit ${LIMIT}`,
        db<SearchResults["feats"]>`
            select id, name, types from feats where name ilike ${pattern}
            ${ranked(db, "name", text)} limit ${LIMIT}`,
    ]);
    return {
        spaces: [...spaces],
        notes: [...notes],
        characters: [...characters],
        spells: [...spells],
        feats: [...feats],
    };
}
