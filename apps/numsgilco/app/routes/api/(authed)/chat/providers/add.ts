import * as z from "zod";
import { chatActions, keySchema, nameSchema } from "@/server/chat/actions.ts";
import { PRESET_IDS } from "@/server/chat/provider.ts";
import { userChatsTag } from "@/server/chat/tags.ts";
import { authed } from "@/server/procedures.ts";

/**
 * `rpc.api.chat.providers.add({ preset, key } | { name, baseUrl, key })`: a provider, kept once
 * its key lists its models.
 */
export default authed.mutation({
    input: z.object({
        preset: z.enum(PRESET_IDS).nullable(),
        name: nameSchema.optional(),
        baseUrl: z.string().max(500).optional(),
        key: keySchema,
    }),
    handler: (ctx, input) => chatActions.addProvider(ctx.db, ctx.chats, ctx.user, input),
    invalidates: (_input, _provider, ctx) => [userChatsTag(ctx.user.id)],
});
