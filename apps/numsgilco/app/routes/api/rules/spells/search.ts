import { query } from "@/server/procedures.ts";
import { spellSearchInput, spells } from "@/server/rules/spells.ts";

/**
 * `rpc.api.rules.spells.search({ name, levels, schools, class, domain, ..., sort, limit, offset })`:
 * a page of the matching spells and the total. Sources (class, domain, subdomain, bloodline,
 * patron, mystery, discipline) are OR'd; levels apply to them, and alone they match a spell at
 * that level from any source. Public.
 */
export default query({
    input: spellSearchInput,
    handler: (ctx, input) => spells.search(ctx.db, input),
});
