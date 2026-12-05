import { query } from "@/server/procedures.ts";
import { ruleLookups } from "@/server/rules/lookups.ts";

/**
 * `rpc.api.rules.lookups()`: what the spell and feat filters offer (classes, schools, domains with
 * their subdomains, bloodlines..., descriptors, feat types) and how many spells and feats there
 * are. Public. Changes only with an import.
 */
export default query({
    handler: (ctx) => ruleLookups(ctx.db),
});
