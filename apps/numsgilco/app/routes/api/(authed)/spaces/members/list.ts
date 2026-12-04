import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";
import { spaceId, spaces } from "@/server/spaces.ts";

/** `rpc.api.spaces.members.list({ spaceId })`: for the owner and editors. */
export default authed.query({
    input: z.object({ spaceId }),
    handler: (ctx, input) => spaces.members(ctx.db, ctx.user, input.spaceId),
    tags: (input) => [spaceTag(input.spaceId)],
});
