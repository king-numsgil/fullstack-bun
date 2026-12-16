import * as z from "zod";
import { chatActions, ulidSchema } from "@/server/chat/actions.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.projects.get({ id })`: a project for its settings, its linked note named. */
export default authed.query({
    input: z.object({ id: ulidSchema }),
    handler: (ctx, input) => chatActions.project(ctx.db, ctx.user, input.id),
    tags: (_input, _project, ctx) => [userChatsTag(ctx.user.id)],
});
