import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.providers.remove({ id })`: deletes its key; its models become inactive, their chats stay. */
export default authed.mutation({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatActions.removeProvider(ctx.db, ctx.chats, ctx.user, input.id),
    invalidates: (_input, _result, ctx) => [userChatsTag(ctx.user.id)],
});
