import * as v from "valibot";
import { authed } from "@/server/procedures.ts";
import { spaceTag, userSpacesTag } from "@/server/policies.ts";
import { memberRole, spaceId, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.members.add({ spaceId, username, role })`: owner only. */
export default authed.mutation({
    input: v.object({ spaceId, username: v.pipe(v.string(), v.trim(), v.minLength(1)), role: memberRole }),
    handler: (ctx, input) => spaces.addMember(ctx.db, ctx.user, input.spaceId, input.username, input.role),
    invalidates: (input, member) => [spaceTag(input.spaceId), userSpacesTag(member.userId)],
});
