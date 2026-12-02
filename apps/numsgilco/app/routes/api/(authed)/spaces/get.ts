import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";
import { spaceId, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.get({ spaceId })`: a space and the caller's role in it; NOT_FOUND for non-members. */
export default authed.query({
    input: v.object({ spaceId }),
    handler: (ctx, input) => spaces.get(ctx.db, ctx.user, input.spaceId),
    tags: (input) => [spaceTag(input.spaceId)],
});
