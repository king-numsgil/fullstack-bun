import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";
import { spaceDescription, spaceId, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.describe({ spaceId, description })`: the front page's Markdown, owner only. */
export default authed.mutation({
    input: v.object({ spaceId, description: spaceDescription }),
    handler: (ctx, input) => spaces.describe(ctx.db, ctx.user, input.spaceId, input.description),
    invalidates: (input) => [spaceTag(input.spaceId)],
});
