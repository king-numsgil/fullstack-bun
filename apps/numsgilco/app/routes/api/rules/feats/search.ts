import { query } from "@/server/procedures.ts";
import { featSearchInput, feats } from "@/server/rules/feats.ts";

/** `rpc.api.rules.feats.search({ name, types, maxBab, maxCasterLevel, limit, offset })`: a page of feats and the total. Public. */
export default query({
    input: featSearchInput,
    handler: (ctx, input) => feats.search(ctx.db, input),
});
