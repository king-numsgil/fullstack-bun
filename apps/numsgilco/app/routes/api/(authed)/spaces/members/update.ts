import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { spaceTag, userSpacesTag } from "@/server/policies.ts";
import { memberRole, spaceId, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.members.update({ spaceId, userId, role })`: owner only. */
export default authed.mutation({
    input: z.object({ spaceId, userId: z.number().int(), role: memberRole }),
    handler: (ctx, input) => spaces.setRole(ctx.db, ctx.user, input.spaceId, input.userId, input.role),
    invalidates: (input) => [spaceTag(input.spaceId), userSpacesTag(input.userId)],
});
