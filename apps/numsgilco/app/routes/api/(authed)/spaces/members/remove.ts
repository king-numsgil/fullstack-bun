import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { spaceTag, userSpacesTag } from "@/server/policies.ts";
import { spaceId, spaces } from "@/server/spaces.ts";

/**
 * `rpc.api.spaces.members.remove({ spaceId, userId })`: owner only. The removed member's
 * open pages of the space refetch and find it gone.
 */
export default authed.mutation({
    input: v.object({ spaceId, userId: v.pipe(v.number(), v.integer()) }),
    handler: (ctx, input) => spaces.removeMember(ctx.db, ctx.user, input.spaceId, input.userId),
    invalidates: (input) => [spaceTag(input.spaceId), userSpacesTag(input.userId)],
});
