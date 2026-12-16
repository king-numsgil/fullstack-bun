import * as z from "zod";
import { nameSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.projects.add({ name })`: an empty project: no prompt, no tools. */
export default authed.mutation({
    input: z.object({ name: nameSchema }),
    handler: (ctx, input) => chatStore.addProject(ctx.db, ctx.user.id, input.name),
    invalidates: (_input, _project, ctx) => [userChatsTag(ctx.user.id)],
});
