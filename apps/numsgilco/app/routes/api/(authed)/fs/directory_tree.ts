import * as z from "zod";
import { fsTool } from "@/server/fs/tool.ts";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.directory_tree({ path, excludePatterns? })`, the MCP tool: everything under
 * `path` as JSON entries `{ name, type: "file" | "directory", children? }`. Glob patterns in
 * `excludePatterns` leave out the entries whose name or relative path they match.
 */
export default authed.query({
    input: z.object({
        path: z.string().describe("\"/\", a space's folder, or a note's folder"),
        excludePatterns: z
            .array(z.string())
            .default([])
            .describe("Glob patterns: entries whose name or relative path matches one are left out"),
    }),
    handler: (ctx, input) => fsTools.directoryTree(ctx.db, ctx.user, input.path, input.excludePatterns),
    tool: fsTool(
        'Everything under a folder, recursively, as JSON: entries { name, type: "file" | "directory", children? }. On "/" it covers every space: prefer a space\'s folder.',
    ),
});
