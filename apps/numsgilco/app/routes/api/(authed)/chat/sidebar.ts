import { chatActions } from "@/server/chat/actions.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.sidebar()`: the caller's projects, and their chats by last change. */
export default authed.query({
    handler: (ctx) => chatActions.sidebar(ctx.db, ctx.user),
    tags: (_input, _sidebar, ctx) => [userChatsTag(ctx.user.id)],
});
