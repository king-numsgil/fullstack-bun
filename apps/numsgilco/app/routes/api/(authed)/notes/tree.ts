import * as z from "zod";
import { notes } from "@/server/notes.ts";
import { authed } from "@/server/procedures.ts";
import { spaceTag } from "@/server/policies.ts";
import { spaceId } from "@/server/spaces.ts";

/** `rpc.api.notes.tree({ spaceId })`: every note of the space the caller may read, by title. */
export default authed.query({
    input: z.object({ spaceId }),
    handler: (ctx, input) => notes.tree(ctx.db, ctx.user, input.spaceId),
    tags: (input) => [spaceTag(input.spaceId)],
});
