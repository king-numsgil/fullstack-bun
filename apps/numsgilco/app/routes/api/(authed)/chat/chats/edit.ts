import * as z from "zod";
import { contentSchema, ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { chatTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.chats.edit({ id, messageId, content })`: a reply's text (its last round),
 * changed in place. Your own messages are edited with `resend`, which branches.
 */
export default authed.mutation({
    input: z.object({ id: ulidSchema, messageId: ulidSchema, content: contentSchema }),
    handler: async (ctx, input) => {
        await chatStore.chat(ctx.db, ctx.user.id, input.id);
        await chatStore.editContent(ctx.db, input.id, input.messageId, input.content);
    },
    invalidates: (input) => [chatTag(input.id)],
});
