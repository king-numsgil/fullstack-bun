import * as z from "zod";
import { nameSchema, paramsSchema, ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.models.update({ id, name?, params?, vision?, tools?, sendReasoning? })`. */
export default authed.mutation({
    input: z.object({
        id: ulidSchema,
        name: nameSchema.optional(),
        params: paramsSchema.optional(),
        vision: z.boolean().optional(),
        tools: z.boolean().optional(),
        sendReasoning: z.boolean().optional(),
    }),
    handler: (ctx, input) => chatStore.updateModel(ctx.db, ctx.user.id, input.id, input),
    invalidates: (_input, _model, ctx) => [userChatsTag(ctx.user.id)],
});
