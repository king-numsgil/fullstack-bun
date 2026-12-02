import { authed } from "@/server/procedures.ts";
import { spaceTag, userSpacesTag } from "@/server/policies.ts";
import { spaces } from "@/server/spaces.ts";

/**
 * `rpc.api.spaces.list()`: the caller's spaces, with their role in each. Follows each
 * space too, for renames and role changes.
 */
export default authed.query({
    handler: (ctx) => spaces.list(ctx.db, ctx.user),
    tags: (_input, list, ctx) => [userSpacesTag(ctx.user.id), ...list.map((space) => spaceTag(space.id))],
});
