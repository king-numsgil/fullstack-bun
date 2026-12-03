import * as v from "valibot";
import { history } from "@/server/history.ts";
import { noteId } from "@/server/notes.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.notes.history.list({ noteId })`: every version of a note, newest first (owner and editors). */
export default authed.query({
    input: v.object({ noteId }),
    handler: (ctx, input) => history.list(ctx.db, ctx.user, input.noteId),
    tags: (_input, result) => [spaceTag(result.spaceId)],
});
