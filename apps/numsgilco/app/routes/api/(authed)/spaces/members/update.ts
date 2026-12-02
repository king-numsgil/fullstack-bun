import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { spaceTag, userSpacesTag } from "@/server/policies.ts";
import { memberRole, spaceId, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.members.update({ spaceId, userId, role })`: owner only. */
export default authed.mutation({
    input: v.object({ spaceId, userId: v.pipe(v.number(), v.integer()), role: memberRole }),
    handler: (ctx, input) => spaces.setRole(ctx.db, ctx.user, input.spaceId, input.userId, input.role),
    invalidates: (input) => [spaceTag(input.spaceId), userSpacesTag(input.userId)],
});
