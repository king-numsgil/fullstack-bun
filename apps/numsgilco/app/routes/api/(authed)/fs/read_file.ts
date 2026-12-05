import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.read_file({ path, head?, tail? })`, the MCP tool: a note as a Markdown file,
 * YAML front matter (visibility, tags, properties) then its text. `head` / `tail`: only the
 * first or last lines.
 */
export default authed.query({
    input: z.object({
        path: z.string().describe('The note\'s file: "/<space>/.../<title>.md"'),
        head: z.number().int().positive().optional().describe("Only the first this many lines"),
        tail: z.number().int().positive().optional().describe("Only the last this many lines"),
    }),
    handler: (ctx, input) => fsTools.readFile(ctx.db, ctx.user, input.path, { head: input.head, tail: input.tail }),
    tool: fsTool(
        "Reads a note: its YAML front matter (visibility, tags, properties), then its Markdown. What it gives is what write_file and edit_file take back. head or tail (not both) give only the first or last lines.",
    ),
});
