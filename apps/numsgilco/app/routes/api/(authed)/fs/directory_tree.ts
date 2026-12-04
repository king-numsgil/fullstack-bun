import * as z from "zod";
import { fsTools } from "@/server/fs/tools.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.directory_tree({ path, excludePatterns? })`, the MCP tool: everything under
 * `path` as JSON entries `{ name, type: "file" | "directory", children? }`. Glob patterns in
 * `excludePatterns` leave out the entries whose name or relative path they match.
 */
export default authed.query({
    input: z.object({ path: z.string(), excludePatterns: z.array(z.string()).default([]) }),
    handler: (ctx, input) => fsTools.directoryTree(ctx.db, ctx.user, input.path, input.excludePatterns),
});
