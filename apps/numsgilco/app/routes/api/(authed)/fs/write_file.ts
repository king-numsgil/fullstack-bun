import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.write_file({ path, content })`, the MCP tool: replaces a note's text, or
 * creates it (owner and editors). Front matter sets visibility, tags and properties; without
 * it they stay. Missing folders on the way become empty notes. The answer lists what the
 * saved note computes that went wrong (`computedProblems`).
 */
export default authed.mutation({
    input: z.object({
        path: z.string().describe('The note\'s file: "/<space>/.../<title>.md"'),
        content: z.string().max(600_000).describe("The whole note: optional YAML front matter, then the Markdown"),
    }),
    handler: (ctx, input) => fsTools.writeFile(ctx.db, ctx.user, input.path, input.content),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
    tool: fsTool(
        "Creates a note, or replaces all of an existing one. With front matter, it sets the visibility, tags and properties; without, an existing note keeps its own (a new one is private). An existing note stays where it is, whatever folders the path names: move it with move_file. Missing folders on the way are created as empty notes. A note the app would refuse (a ```vars block with a mistake, a bad property name) is not saved, and the answer says why; a saved note whose vars, = values or queries fail when computed (a cycle, a call to a function another note lacks) has them listed in the answer. For a change to part of a note, use edit_file.",
        { destructiveHint: true, idempotentHint: true },
    ),
});
