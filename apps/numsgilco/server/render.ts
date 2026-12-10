// What a body needs from the database before it renders (renderMarkdown is synchronous).
// Every caller of renderMarkdown that shows a note or a space's description loads it here;
// a construct that needs data adds its part to RenderData and its loading below.
import type { SQL } from "bun";
import type { SessionUser } from "@numsgil/framework/server";
import { loadAttachments } from "./attachments.ts";
import type { RenderData } from "./markdown.ts";
import type { QuerySelf } from "@/app/markdown/compute/outcomes.ts";
import { runBody } from "./query/run.ts";
import { loadNoteRenders } from "./renders/embeds.ts";
import { loadRulesEntries } from "./rules/links.ts";
import type { Ulid } from "./ulid.ts";

/**
 * `body`'s data for `viewer`, in `spaceId`; `self` is the note it is, if any: its queries leave
 * it out, and read it as `this`; its `= values` and ```vars are computed in it.
 */
export async function loadRenderData(
    db: SQL,
    viewer: SessionUser,
    spaceId: Ulid,
    self: QuerySelf | null,
    body: string,
): Promise<Required<RenderData>> {
    const [computed, attachments, rules, renders] = await Promise.all([
        runBody(db, viewer, spaceId, self, body),
        loadAttachments(db, spaceId, body),
        loadRulesEntries(db, body),
        loadNoteRenders(db, spaceId, body),
    ]);
    return { computed, attachments, rules, renders };
}
