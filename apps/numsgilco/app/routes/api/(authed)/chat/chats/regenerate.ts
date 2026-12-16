import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.chats.regenerate({ id, replyId, modelId? })`: another reply beside `replyId`, the whole turn again. */
export default authed.mutation({
    input: z.object({ id: ulidSchema, replyId: ulidSchema, modelId: ulidSchema.optional() }),
    handler: (ctx, input) =>
        chatActions.regenerate(ctx.db, ctx.chats, ctx.user, {
            chatId: input.id,
            replyId: input.replyId,
            modelId: input.modelId,
        }),
});
