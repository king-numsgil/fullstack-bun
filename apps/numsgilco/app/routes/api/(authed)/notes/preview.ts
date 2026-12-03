import * as v from "valibot";
import { noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceId } from "@/server/spaces.ts";

/**
 * `rpc.api.notes.preview({ spaceId, body, noteId? })`: the body rendered as it would be saved
 * (owner and editors). `noteId`, the note being edited, is left out of its own queries.
 */
export default authed.query({
    input: v.object({
        spaceId,
        body: v.pipe(v.string(), v.maxLength(500_000)),
        noteId: v.optional(v.nullable(noteId), null),
    }),
    handler: (ctx, input) => notes.preview(ctx.db, ctx.user, input.spaceId, input.body, input.noteId),
});
