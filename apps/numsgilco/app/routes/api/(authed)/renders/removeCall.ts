import * as z from "zod";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { renderStore } from "@/server/renders/store.ts";
import { ulidSchema } from "@/server/ulid.ts";

/**
 * `rpc.api.renders.removeCall({ id })`: deletes one of the caller's calls with every render
 * it made, and their files. People only: never give it a `tool`.
 */
export default authed.mutation({
    input: z.object({ id: ulidSchema }),
    handler: async (ctx, input) => {
        await renderStore.removeCall(ctx.db, ctx.storage, ctx.user.id, input.id);
        return { id: input.id };
    },
    invalidates: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
});
