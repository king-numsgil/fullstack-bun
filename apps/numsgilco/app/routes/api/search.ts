import * as z from "zod";
import { query } from "@/server/procedures.ts";
import { search } from "@/server/search.ts";

/**
 * `rpc.api.search({ text })`: what the command palette offers, by name. Spells and feats for
 * anyone; the caller's spaces, readable notes and characters once signed in.
 */
export default query({
    input: z.object({ text: z.string().trim().min(1).max(100) }),
    handler: (ctx, input) => search(ctx.db, ctx.user, input.text),
});
