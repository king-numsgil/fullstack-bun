import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { spaceTag, userSpacesTag } from "@/server/policies.ts";
import { memberRole, spaceId, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.members.add({ spaceId, username, role })`: owner only. */
export default authed.mutation({
    input: z.object({ spaceId, username: z.string().trim().min(1), role: memberRole }),
    handler: (ctx, input) => spaces.addMember(ctx.db, ctx.user, input.spaceId, input.username, input.role),
    invalidates: (input, member) => [spaceTag(input.spaceId), userSpacesTag(member.userId)],
});
