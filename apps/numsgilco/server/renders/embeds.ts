// The renders a body shows (![[render:<id>]]), loaded before it renders (server/render.ts):
// only renders made by the owner of the body's space. Anything else (deleted, someone
// else's) is missing, and shows the placeholder.
import type { SQL } from "bun";
import { linkedRenders } from "../markdown.ts";
import { renderShownIn } from "../policies.ts";
import type { Ulid } from "../ulid.ts";

/** A render as a note shows it: its thumbnail, opening the original. */
export interface NoteRender {
    id: string;
    url: string;
    thumbUrl: string;
    width: number;
    height: number;
}

/** By render id. */
export type NoteRenders = ReadonlyMap<string, NoteRender>;

/** The renders `body` names that a note of `spaceId` may show. */
export async function loadNoteRenders(db: SQL, spaceId: Ulid, body: string): Promise<NoteRenders> {
    if (!body.includes("render:")) return new Map();
    const ids = linkedRenders(body);
    if (ids.length === 0) return new Map();
    const rows = await db<NoteRender[]>`
        select i.id, i.url, i.thumb_url as "thumbUrl", i.width, i.height
        from generation_images i join generations on generations.id = i.generation_id
        where i.id in ${db(ids)} and ${renderShownIn(db, spaceId)}`;
    return new Map(rows.map((row) => [row.id, row]));
}
