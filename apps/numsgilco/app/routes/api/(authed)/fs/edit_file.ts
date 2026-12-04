import * as z from "zod";
import { fsTools } from "@/server/fs/tools.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.edit_file({ path, edits, dryRun? })`, the MCP tool: exact replacements in a
 * note as read_file shows it, each `oldText` found exactly once, in order (owner and
 * editors). Answers with the diff; `dryRun` saves nothing.
 */
export default authed.mutation({
    input: z.object({
        path: z.string(),
        edits: z.array(z.object({ oldText: z.string(), newText: z.string() })).min(1),
        dryRun: z.boolean().default(false),
    }),
    handler: (ctx, input) => fsTools.editFile(ctx.db, ctx.user, input.path, input.edits, input.dryRun),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
});
