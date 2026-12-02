import * as v from "valibot";
import { noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";

/** `rpc.api.notes.pin({ noteId, pinned })`: on or off the space's front page (owner and editors). */
export default authed.mutation({
    input: v.object({ noteId, pinned: v.boolean() }),
    handler: (ctx, input) => notes.pin(ctx.db, ctx.user, input.noteId, input.pinned),
    invalidates: (_input, note) => [spaceTag(note.spaceId)],
});
