import * as v from "valibot";
import { noteId, notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";

/** `rpc.api.notes.remove({ noteId })`: owner and editors. Its children move to the top. */
export default authed.mutation({
    input: v.object({ noteId }),
    handler: (ctx, input) => notes.remove(ctx.db, ctx.user, input.noteId),
    invalidates: (_input, deleted) => [spaceTag(deleted.spaceId)],
});
