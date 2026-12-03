import * as v from "valibot";
import { noteFields, noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";

/**
 * `rpc.api.notes.update({ noteId, fields, baseVersion? })`: replaces every field (owner and
 * editors), as a new version. `baseVersion`: the version the editor opened; CONFLICT if
 * someone saved since.
 */
export default authed.mutation({
    input: v.object({ noteId, fields: noteFields, baseVersion: v.optional(v.pipe(v.number(), v.integer())) }),
    handler: (ctx, input) =>
        notes.update(ctx.db, ctx.user, input.noteId, input.fields, { baseVersion: input.baseVersion }),
    invalidates: (_input, note) => [spaceTag(note.spaceId)],
});
