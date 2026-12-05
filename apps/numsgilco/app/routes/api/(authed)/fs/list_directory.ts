import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.list_directory({ path })`, the MCP tool: "[DIR] name" and "[FILE] name.md"
 * lines. "/" lists the caller's spaces; a space or a note lists the notes in it.
 */
export default authed.query({
    input: z.object({ path: z.string().describe("\"/\", a space's folder, or a note's folder") }),
    handler: (ctx, input) => fsTools.listDirectory(ctx.db, ctx.user, input.path),
    tool: fsTool(
        'Lists a folder: each entry on a line, "[DIR] name" or "[FILE] name.md". "/" lists the user\'s spaces; a space\'s or a note\'s folder lists the notes in it.',
    ),
});
