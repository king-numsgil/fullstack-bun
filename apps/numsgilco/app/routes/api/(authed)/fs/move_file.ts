import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.move_file({ source, destination })`, the MCP tool: renames a note and/or moves
 * it to another folder of its space (owner and editors). Links follow a renamed note.
 */
export default authed.mutation({
    input: z.object({
        source: z.string().describe("The note's file now"),
        destination: z.string().describe("Its new file, in the same space"),
    }),
    handler: (ctx, input) => fsTools.moveFile(ctx.db, ctx.user, input.source, input.destination),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
    tool: fsTool(
        "Renames a note, moves it to another folder of its space, or both; its children move with it. Links to a renamed note are updated. It never replaces another note, and missing folders on the way are created as empty notes. Notes cannot move between spaces.",
        { destructiveHint: false },
    ),
});
