import * as z from "zod";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { renderStore } from "@/server/renders/store.ts";

/**
 * `rpc.api.renders.list({ ... })`: the caller's finished calls and their renders, newest
 * first, for the Gallery. The model's own listing is list_renders (compact, paged).
 */
export default authed.query({
    input: z.object({
        text: z.string().min(1).max(200).optional(),
        date: z
            .string()
            .regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "YYYY, YYYY-MM or YYYY-MM-DD")
            .optional(),
        client: z.string().max(253).optional(),
        limit: z.number().int().min(1).max(500).default(20),
    }),
    handler: (ctx, input) => renderStore.list(ctx.db, ctx.user.id, input),
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
});
