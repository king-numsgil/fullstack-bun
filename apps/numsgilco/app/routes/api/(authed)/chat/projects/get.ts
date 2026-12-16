import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.projects.get({ id })`: a project, for its settings. */
export default authed.query({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatStore.project(ctx.db, ctx.user.id, input.id),
    tags: (_input, _project, ctx) => [userChatsTag(ctx.user.id)],
});
