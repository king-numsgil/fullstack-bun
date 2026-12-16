import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.chats.messages({ id, ids })`: those messages' bodies (text, rounds, HTML). Not live. */
export default authed.query({
    input: z.object({ id: ulidSchema, ids: z.array(ulidSchema).max(1000) }),
    handler: (ctx, input) => chatActions.messages(ctx.db, ctx.user, input.id, input.ids),
});
