import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.delete_file({ path })`, the MCP tool: moves a note to its space's trash (owner
 * and editors), where it can be restored for 30 days.
 */
export default authed.mutation({
    input: z.object({ path: z.string().describe('The note\'s file: "/<space>/.../<title>.md"') }),
    handler: (ctx, input) => fsTools.deleteFile(ctx.db, ctx.user, input.path),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
    tool: fsTool("Moves a note to its space's trash, where the user can restore it from the app for 30 days.", {
        destructiveHint: true,
        idempotentHint: true,
    }),
});
