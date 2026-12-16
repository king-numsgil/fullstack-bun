import * as z from "zod";
import { chatActions } from "@/server/chat/actions.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.projects.notes({ text })`: notes a project's prompt can be, the user's readable
 * ones: the most recently changed without text, else by title. Asked as the picker is typed in.
 */
export default authed.query({
    input: z.object({ text: z.string().max(100) }),
    handler: (ctx, input) => chatActions.promptNotes(ctx.db, ctx.user, input.text),
});
