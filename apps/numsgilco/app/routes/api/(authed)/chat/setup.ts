import { chatActions } from "@/server/chat/actions.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.setup()`: the caller's providers, models and chat settings, the presets and the tools. */
export default authed.query({
    handler: (ctx) => chatActions.setup(ctx.db, ctx.chats, ctx.user),
    tags: (_input, _setup, ctx) => [userChatsTag(ctx.user.id)],
});
