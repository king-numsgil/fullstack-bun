import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.models.remove({ id })`: inactive and out of the pickers; its chats keep it. */
export default authed.mutation({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatStore.removeModel(ctx.db, ctx.user.id, input.id),
    invalidates: (_input, _result, ctx) => [userChatsTag(ctx.user.id)],
});
