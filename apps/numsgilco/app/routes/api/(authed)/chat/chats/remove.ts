import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { chatTag, userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.chats.remove({ id })`: the chat, for good (the page asks first). */
export default authed.mutation({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatStore.removeChat(ctx.db, ctx.user.id, input.id),
    invalidates: (input, _result, ctx) => [chatTag(input.id), userChatsTag(ctx.user.id)],
});
