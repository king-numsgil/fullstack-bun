import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.search_files({ path, pattern, excludePatterns? })`, the MCP tool: the paths of
 * the notes and folders under `path` whose name matches `pattern`, a glob or else text in
 * the name (case ignored). Names only: the notes' text is not searched.
 */
export default authed.query({
    input: z.object({
        path: z.string().describe('Where to search: "/" for every space, or a folder'),
        pattern: z.string().min(1).describe('A glob ("*.md", "Chapter ?.md") or else text the name contains'),
        excludePatterns: z
            .array(z.string())
            .default([])
            .describe("Glob patterns: entries whose name or relative path matches one are left out"),
    }),
    handler: (ctx, input) => fsTools.searchFiles(ctx.db, ctx.user, input.path, input.pattern, input.excludePatterns),
    tool: fsTool(
        "Finds notes and folders by name under a folder, recursively, case ignored: their paths, one per line. Names only: the notes' text is not searched.",
    ),
});
