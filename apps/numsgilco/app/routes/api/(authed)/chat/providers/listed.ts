import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.providers.listed({ id })`: the models the provider lists (kept a few minutes),
 * for the Add model dropdown, each saying whether it is added already. Not live.
 */
export default authed.query({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatActions.listed(ctx.db, ctx.chats, ctx.user, input.id),
});
