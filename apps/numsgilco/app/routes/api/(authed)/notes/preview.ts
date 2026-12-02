import * as v from "valibot";
import { notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceId } from "@/server/spaces.ts";

/** `rpc.api.notes.preview({ spaceId, body })`: the body rendered as it would be saved (owner and editors). */
export default authed.query({
    input: v.object({ spaceId, body: v.pipe(v.string(), v.maxLength(500_000)) }),
    handler: (ctx, input) => notes.preview(ctx.db, ctx.user, input.spaceId, input.body),
});
