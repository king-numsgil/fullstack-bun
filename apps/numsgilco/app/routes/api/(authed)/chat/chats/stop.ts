import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.chats.stop({ id, replyId })`: stops a reply streaming or waiting for approval; its text stays. */
export default authed.mutation({
    input: z.object({ id: ulidSchema, replyId: ulidSchema }),
    handler: (ctx, input) => ctx.chats.runtime.stop(ctx.user, input.id, input.replyId),
});
