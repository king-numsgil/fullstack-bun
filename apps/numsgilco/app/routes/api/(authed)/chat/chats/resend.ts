import * as z from "zod";
import { chatActions, contentSchema, ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.chats.resend({ id, messageId, content, modelId? })`: your message, edited: a
 * sibling with the new text, then its reply (the original stays, a branch away).
 */
export default authed.mutation({
    input: z.object({
        id: ulidSchema,
        messageId: ulidSchema,
        content: contentSchema,
        modelId: ulidSchema.optional(),
    }),
    handler: (ctx, input) =>
        chatActions.resend(ctx.db, ctx.chats, ctx.user, {
            chatId: input.id,
            messageId: input.messageId,
            content: input.content,
            modelId: input.modelId,
        }),
});
