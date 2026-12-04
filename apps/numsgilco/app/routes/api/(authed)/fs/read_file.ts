import * as z from "zod";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.read_file({ path, head?, tail? })`, the MCP tool: a note as a Markdown file,
 * YAML front matter (visibility, tags, properties) then its text. `head` / `tail`: only the
 * first or last lines.
 */
export default authed.query({
    input: z.object({
        path: z.string(),
        head: z.number().int().positive().optional(),
        tail: z.number().int().positive().optional(),
    }),
    handler: (ctx, input) => fsTools.readFile(ctx.db, ctx.user, input.path, { head: input.head, tail: input.tail }),
});
