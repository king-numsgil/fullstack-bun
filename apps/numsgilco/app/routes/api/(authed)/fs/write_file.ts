import * as z from "zod";
import { fsTools } from "@/server/fs/tools.ts";
import { spaceTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.fs.write_file({ path, content })`, the MCP tool: replaces a note's text, or
 * creates it (owner and editors). Front matter sets visibility, tags and properties; without
 * it they stay. Missing folders on the way become empty notes.
 */
export default authed.mutation({
    input: z.object({ path: z.string(), content: z.string().max(600_000) }),
    handler: (ctx, input) => fsTools.writeFile(ctx.db, ctx.user, input.path, input.content),
    invalidates: (_input, result) => [spaceTag(result.spaceId)],
});
