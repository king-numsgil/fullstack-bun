import * as z from "zod";
import { ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { authed } from "@/server/procedures.ts";

/** `rpc.api.chat.projects.deletion({ id })`: how many chats deleting the project takes, for its confirmation. */
export default authed.query({
    input: z.object({ id: ulidSchema }),
    handler: async (ctx, input) => ({ chats: await chatStore.projectChats(ctx.db, ctx.user.id, input.id) }),
});
