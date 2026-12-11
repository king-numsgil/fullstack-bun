import * as z from "zod";
import { userRendersTag } from "@/server/policies.ts";
import { authed } from "@/server/procedures.ts";
import { renderStore } from "@/server/renders/store.ts";
import { ulidSchema } from "@/server/ulid.ts";

/**
 * `rpc.api.renders.list({ ... })`: a page of the Gallery's grid, the caller's finished calls
 * and their renders, newest first, without prompts or settings (`renders.getCall` has them).
 * `before` pages down; `after` gives the calls made since. The model's own listing is
 * list_renders (one line per call).
 */
export default authed.query({
    input: z.object({
        date: z
            .string()
            .regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "YYYY, YYYY-MM or YYYY-MM-DD")
            .optional(),
        client: z.string().max(253).optional(),
        before: ulidSchema.optional(),
        after: ulidSchema.optional(),
        limit: z.number().int().min(1).max(200).default(60),
    }),
    handler: (ctx, input) => renderStore.gallery(ctx.db, ctx.user.id, input),
    tags: (_input, _result, ctx) => [userRendersTag(ctx.user.id)],
});
