import * as z from "zod";
import { nameSchema, paramsSchema, toolsSchema, ulidSchema } from "@/server/chat/actions.ts";
import { chatStore } from "@/server/chat/store.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.projects.update({ id, ... })`: its name, prompt (text, or a note that replaces
 * it), default model, parameters and tools (each "on" or "ask"; one left out is off).
 */
export default authed.mutation({
    input: z.object({
        id: ulidSchema,
        name: nameSchema.optional(),
        systemPrompt: z.string().max(1_000_000).optional(),
        noteId: ulidSchema.nullable().optional(),
        modelId: ulidSchema.nullable().optional(),
        params: paramsSchema.optional(),
        tools: toolsSchema.optional(),
    }),
    handler: (ctx, input) => chatStore.updateProject(ctx.db, ctx.user.id, input.id, input),
    invalidates: (_input, _project, ctx) => [userChatsTag(ctx.user.id)],
});
