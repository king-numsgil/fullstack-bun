import * as z from "zod";
import { requireRole, spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { loadStoredNotes } from "@/server/query/load.ts";
import { spaceId } from "@/server/spaces.ts";

/**
 * `rpc.api.notes.context({ spaceId })`: every note of the space the caller may read, as
 * queries see them (properties and vars, never bodies), for a page with controls to recompute
 * itself in the browser. Follows the space.
 */
export default authed.query({
    input: z.object({ spaceId }),
    handler: async (ctx, input) => {
        await requireRole(ctx.db, input.spaceId, ctx.user);
        return await loadStoredNotes(ctx.db, ctx.user, input.spaceId);
    },
    tags: (input) => [spaceTag(input.spaceId)],
});
