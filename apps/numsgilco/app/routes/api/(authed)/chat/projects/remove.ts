import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { chatTag, userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.projects.remove({ id })`: the project and its chats, for good (the page asks first). */
export default authed.mutation({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatStore.removeProject(ctx.db, ctx.user.id, input.id),
    invalidates: (_input, chats, ctx) => [userChatsTag(ctx.user.id), ...chats.map(chatTag)],
});
