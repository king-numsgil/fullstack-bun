import * as z from "zod";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.search_files({ path, pattern, excludePatterns? })`, the MCP tool: the paths of
 * the notes and folders under `path` whose name matches `pattern`, a glob or else text in
 * the name (case ignored). Names only: the notes' text is not searched.
 */
export default authed.query({
    input: z.object({
        path: z.string(),
        pattern: z.string().min(1),
        excludePatterns: z.array(z.string()).default([]),
    }),
    handler: (ctx, input) => fsTools.searchFiles(ctx.db, ctx.user, input.path, input.pattern, input.excludePatterns),
});
