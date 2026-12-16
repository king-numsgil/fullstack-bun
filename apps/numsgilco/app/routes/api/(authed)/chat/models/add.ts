import * as z from "zod";
import { nameSchema, ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.models.add({ providerId, model, name? })`: a model of a provider, from its list
 * or typed by hand; vision and tools start off. One removed before comes back active.
 */
export default authed.mutation({
    input: z.object({
        providerId: ulidSchema,
        model: z.string().trim().min(1).max(300),
        name: nameSchema.optional(),
    }),
    handler: (ctx, input) =>
        chatStore.addModel(ctx.db, ctx.user.id, input.providerId, {
            model: input.model,
            name: input.name ?? input.model.split("/").at(-1) ?? input.model,
        }),
    invalidates: (_input, _model, ctx) => [userChatsTag(ctx.user.id)],
});
