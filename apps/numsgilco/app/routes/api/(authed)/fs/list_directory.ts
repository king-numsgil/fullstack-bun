import * as z from "zod";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.list_directory({ path })`, the MCP tool: "[DIR] name" and "[FILE] name.md"
 * lines. "/" lists the caller's spaces; a space or a note lists the notes in it.
 */
export default authed.query({
    input: z.object({ path: z.string() }),
    handler: (ctx, input) => fsTools.listDirectory(ctx.db, ctx.user, input.path),
});
