import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.updateSettings({ titleModelId?, titlePrompt? })`: the model that titles chats, and its prompt. */
export default authed.mutation({
    input: z.object({
        titleModelId: ulidSchema.nullable().optional(),
        titlePrompt: z.string().max(10_000).optional(),
    }),
    handler: (ctx, input) => chatStore.updateSettings(ctx.db, ctx.user.id, input),
    invalidates: (_input, _settings, ctx) => [userChatsTag(ctx.user.id)],
});
