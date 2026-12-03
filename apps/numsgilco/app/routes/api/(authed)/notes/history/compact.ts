import * as v from "valibot";
import { history } from "@/server/history.ts";
import { noteId } from "@/server/notes.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.notes.history.compact({ noteId })`: forgets every version but the current one (owner and editors). */
export default authed.mutation({
    input: v.object({ noteId }),
    handler: (ctx, input) => history.compact(ctx.db, ctx.user, input.noteId),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
});
