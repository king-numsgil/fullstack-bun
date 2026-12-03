import * as v from "valibot";
import { noteId } from "@/server/notes.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { trash } from "@/server/trash.ts";

/** `rpc.api.trash.forget({ noteId })`: deletes a trashed note for good, with its history (owner and editors). */
export default authed.mutation({
    input: v.object({ noteId }),
    handler: (ctx, input) => trash.forget(ctx.db, ctx.user, input.noteId),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
});
