import * as z from "zod";
import { nameSchema, paramsSchema, ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { chatTag, userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.chats.update({ id, title?, modelId?, params? })`: a title given by hand (never
 * generated again), another model, the chat's own parameters.
 */
export default authed.mutation({
    input: z.object({
        id: ulidSchema,
        title: nameSchema.optional(),
        modelId: ulidSchema.optional(),
        params: paramsSchema.optional(),
    }),
    handler: (ctx, input) =>
        chatStore.updateChat(ctx.db, ctx.user.id, input.id, {
            ...(input.title ? { title: input.title, titleSet: true } : {}),
            modelId: input.modelId,
            params: input.params,
        }),
    invalidates: (input, _chat, ctx) => [chatTag(input.id), userChatsTag(ctx.user.id)],
});
