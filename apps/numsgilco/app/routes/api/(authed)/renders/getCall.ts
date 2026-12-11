import * as z from "zod";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { renderStore } from "@/server/renders/store.ts";
import { ulidSchema } from "@/server/ulid.ts";

/**
 * `rpc.api.renders.getCall({ id })`: one of the caller's calls, its prompt, settings and
 * renders, for the Gallery's info panel (people only: get_render is the model's). NOT_FOUND
 * for another user's, or a deleted one.
 */
export default authed.query({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => renderStore.callWithRenders(ctx.db, ctx.user.id, input.id),
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
});
