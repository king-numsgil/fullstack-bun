import * as z from "zod";
import { fsTools } from "@/server/fs/tools.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.move_file({ source, destination })`, the MCP tool: renames a note and/or moves
 * it to another folder of its space (owner and editors). Links follow a renamed note.
 */
export default authed.mutation({
    input: z.object({ source: z.string(), destination: z.string() }),
    handler: (ctx, input) => fsTools.moveFile(ctx.db, ctx.user, input.source, input.destination),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
});
