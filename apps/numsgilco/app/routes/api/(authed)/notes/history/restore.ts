import * as z from "zod";
import { history } from "@/server/history.ts";
import { noteId } from "@/server/notes.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.notes.history.restore({ noteId, version })`: brings an older version back, as a new one (owner and editors). */
export default authed.mutation({
    input: z.object({ noteId, version: z.number().int().min(1) }),
    handler: (ctx, input) => history.restore(ctx.db, ctx.user, input.noteId, input.version),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
});
