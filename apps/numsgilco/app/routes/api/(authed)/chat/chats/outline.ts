import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { chatTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.chats.outline({ id })`: the chat and its messages' tree (ids, parents, status,
 * version), never their text: the page fetches a body once per version (`messages`). Live: the
 * same tag carries a streaming reply's deltas.
 */
export default authed.query({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatActions.outline(ctx.db, ctx.user, input.id),
    tags: (input) => [chatTag(input.id)],
});
