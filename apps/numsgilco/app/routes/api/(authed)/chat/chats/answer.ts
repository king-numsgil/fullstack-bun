import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.chats.answer({ id, replyId, callId, allow })`: allows or refuses a tool call
 * waiting for approval; once none waits, the turn goes on.
 */
export default authed.mutation({
    input: z.object({ id: ulidSchema, replyId: ulidSchema, callId: z.string().min(1).max(200), allow: z.boolean() }),
    handler: (ctx, input) => ctx.chats.runtime.answer(ctx.user, input.id, input.replyId, input.callId, input.allow),
});
