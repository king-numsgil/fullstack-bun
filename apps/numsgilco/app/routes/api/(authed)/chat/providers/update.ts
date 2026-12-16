import * as z from "zod";
import { chatActions, keySchema, nameSchema, ulidSchema } from "@/server/chat/actions.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.providers.update({ id, name?, key? })`: a new name, or a new key (checked first). */
export default authed.mutation({
    input: z.object({ id: ulidSchema, name: nameSchema.optional(), key: keySchema.optional() }),
    handler: (ctx, input) => chatActions.updateProvider(ctx.db, ctx.chats, ctx.user, input.id, input),
    invalidates: (_input, _provider, ctx) => [userChatsTag(ctx.user.id)],
});
