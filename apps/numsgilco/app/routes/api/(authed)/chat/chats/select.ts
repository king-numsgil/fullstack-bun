import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { chatTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.chats.select({ id, messageId })`: shows the branch through that message (the ‹ n/m › arrows). */
export default authed.mutation({
    input: z.object({ id: ulidSchema, messageId: ulidSchema }),
    handler: (ctx, input) => chatActions.select(ctx.db, ctx.user, input.id, input.messageId),
    invalidates: (input) => [chatTag(input.id)],
});
