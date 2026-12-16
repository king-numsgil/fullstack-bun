import * as z from "zod";
import { chatActions, contentSchema, ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.chats.start({ projectId, modelId, content })`: a new chat, its first message and its reply. */
export default authed.mutation({
    input: z.object({ projectId: ulidSchema, modelId: ulidSchema, content: contentSchema }),
    handler: (ctx, input) => chatActions.start(ctx.db, ctx.chats, ctx.user, input),
});
