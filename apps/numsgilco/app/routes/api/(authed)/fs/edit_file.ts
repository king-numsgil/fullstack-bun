import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.edit_file({ path, edits, dryRun? })`, the MCP tool: exact replacements in a
 * note as read_file shows it, each `oldText` found exactly once, in order (owner and
 * editors). Answers with the diff, and what the note computes that went wrong; `dryRun` saves
 * nothing, and says when saving would be refused.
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
        dryRun: z
            .boolean()
            .default(false)
            .describe("Only show the diff, saving nothing; it also says whether saving would be refused, and why"),
    }),
    handler: (ctx, input) => fsTools.editFile(ctx.db, ctx.user, input.path, input.edits, input.dryRun),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
    tool: fsTool(
        "Changes part of a note: exact text replacements in the file as read_file shows it, front matter included. Each oldText must appear exactly once (add surrounding text to make it unique). Answers with a unified diff of the change. A change the app would refuse (a ```vars block with a mistake, a bad property name) saves nothing; a saved note whose vars, = values or queries fail when computed (a cycle, a call to a function another note lacks) is listed after the diff.",
        { destructiveHint: true },
    ),
});
