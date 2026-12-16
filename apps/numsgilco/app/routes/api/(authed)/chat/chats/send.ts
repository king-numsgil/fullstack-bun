import * as z from "zod";
import { chatActions, contentSchema, ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.chats.send({ id, parentId, content, modelId? })`: your message after `parentId`
 * (the reply shown last), then its reply. `modelId` moves the chat to that model first.
 */
export default authed.mutation({
    input: z.object({
        id: ulidSchema,
        parentId: ulidSchema.nullable(),
        content: contentSchema,
        modelId: ulidSchema.optional(),
    }),
    handler: (ctx, input) =>
        chatActions.send(ctx.db, ctx.chats, ctx.user, {
            chatId: input.id,
            parentId: input.parentId,
            content: input.content,
            modelId: input.modelId,
        }),
});
