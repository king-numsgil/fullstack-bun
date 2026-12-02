import * as v from "valibot";
import { noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";

/**
 * `rpc.api.notes.get({ noteId })`: a note rendered for the caller, with its parents,
 * children and backlinks. NOT_FOUND for notes they may not read. Follows its whole space:
 * a change elsewhere can change its links and backlinks.
 */
export default authed.query({
    input: v.object({ noteId }),
    handler: (ctx, input) => notes.get(ctx.db, ctx.user, input.noteId),
    tags: (_input, note) => [spaceTag(note.spaceId)],
});
