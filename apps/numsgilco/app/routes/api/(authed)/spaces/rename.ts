import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";
import { spaceId, spaceName, spaces } from "@/server/spaces.ts";

/**
 * `rpc.api.spaces.rename({ spaceId, name })`, owner only. Every member's list of spaces
 * shows the name, and they all follow the space's tag.
 */
export default authed.mutation({
    input: v.object({ spaceId, name: spaceName }),
    handler: (ctx, input) => spaces.rename(ctx.db, ctx.user, input.spaceId, input.name),
    invalidates: (input) => [spaceTag(input.spaceId)],
});
