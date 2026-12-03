import * as v from "valibot";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { spaceId } from "@/server/spaces.ts";
import { trash } from "@/server/trash.ts";

/** `rpc.api.trash.list({ spaceId })`: a space's deleted notes, kept 30 days (owner and editors). */
export default authed.query({
    input: v.object({ spaceId }),
    handler: (ctx, input) => trash.list(ctx.db, ctx.user, input.spaceId),
    tags: (input) => [spaceTag(input.spaceId)],
});
