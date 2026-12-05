import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.read_multiple_files({ paths })`, the MCP tool: each note after its path,
 * separated by "---" lines. One that cannot be read says why in its place.
 */
export default authed.query({
    input: z.object({ paths: z.array(z.string()).min(1).max(50).describe("The notes' files, at most 50") }),
    handler: (ctx, input) => fsTools.readMultipleFiles(ctx.db, ctx.user, input.paths),
    tool: fsTool(
        'Reads several notes at once, as read_file does: each after a "<path>:" line, separated by "---" lines. A note that cannot be read says why in its place; the others are still read.',
    ),
});
