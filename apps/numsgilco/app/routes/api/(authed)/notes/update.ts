import * as v from "valibot";
import { noteFields, noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";

/** `rpc.api.notes.update({ noteId, fields })`: replaces every field (owner and editors). */
export default authed.mutation({
    input: v.object({ noteId, fields: noteFields }),
    handler: (ctx, input) => notes.update(ctx.db, ctx.user, input.noteId, input.fields),
    invalidates: (_input, note) => [spaceTag(note.spaceId)],
});
