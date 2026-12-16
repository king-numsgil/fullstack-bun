import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.chats.export({ id })`: the branch shown as JSONL, one message per line as the
 * model was sent it (system prompt first, tool rounds unfolded), with each reply's model,
 * parameters and time. The page saves it as a file.
 */
export default authed.query({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatActions.exportChat(ctx.db, ctx.user, input.id),
});
