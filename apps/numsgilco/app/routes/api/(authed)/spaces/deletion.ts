import * as z from "zod";
import { authed } from "@/server/procedures.ts";
import { spaceId, spaces } from "@/server/spaces.ts";

/**
 * `rpc.api.spaces.deletion({ spaceId })`, owner only: how many notes, versions, trashed
 * notes, files and members deleting the space would take, for its confirmation. Deleting
 * itself is not a procedure (`DELETE /spaces/<id>`, server.ts), so no MCP client can do it.
 */
export default authed.query({
    input: z.object({ spaceId }),
    handler: (ctx, input) => spaces.deletion(ctx.db, ctx.user, input.spaceId),
});
