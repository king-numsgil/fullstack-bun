import * as z from "zod";
import { RpcError } from "@numsgil/framework/errors";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { answerFor, callTool } from "@/server/renders/answer.ts";
import { ulidSchema } from "@/server/ulid.ts";

/** How long it waits for a call still rendering: under Claude's 230 s limit on a call. */
const WAIT_MS = 200_000;

/**
 * `rpc.api.renders.get_job({ id })`, the MCP tool: a call's renders, waiting up to 200 s
 * for one still running. For clients that do not take tasks, after generate answered with
 * the call's id.
 */
export default authed.query({
    input: z.object({ id: ulidSchema.describe("The call's id, as generate gave it") }),
    handler: async (ctx, input) => {
        if (!ctx.renders) throw new RpcError("INTERNAL", "Image generation is not set up on this server");
        return answerFor(input.id, await ctx.renders.outcome(ctx.user.id, input.id, WAIT_MS));
    },
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
    tool: callTool(
        "Waits for an image generation call that generate answered with an id (up to 200 s; call again if it is still rendering), then gives its renders like generate does.",
        { idempotentHint: true, openWorldHint: true },
    ),
});
