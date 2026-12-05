import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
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
        path: z.string().describe('The note\'s file: "/<space>/.../<title>.md"'),
        edits: z
            .array(
                z.object({
                    oldText: z.string().describe("Text to find, exactly as read_file shows it: it must appear once"),
                    newText: z.string().describe("What replaces it"),
                }),
            )
            .min(1)
            .describe("Applied in order, each to the result of the one before"),
        dryRun: z.boolean().default(false).describe("Only show the diff, saving nothing"),
    }),
    handler: (ctx, input) => fsTools.editFile(ctx.db, ctx.user, input.path, input.edits, input.dryRun),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
    tool: fsTool(
        "Changes part of a note: exact text replacements in the file as read_file shows it, front matter included. Each oldText must appear exactly once (add surrounding text to make it unique). Answers with a unified diff of the change.",
        { destructiveHint: true },
    ),
});
